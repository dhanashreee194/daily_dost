import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  SYNC_ENTITIES, SYNC_PROTOCOL, applyPatchLww, camelToSnake, can, canOnRow, isReadOnlyEntity, parseHlc, uuidv7, visibleOwnerIds,
  type Actor, type Mutation, type Resource, type MutationResult, type Permission, type PulledChange, type PullResponse,
  type PushResponse, type SyncRow,
} from '@simplecrm/shared';
import { DbService } from '../db/db.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { normalizePhone } from '../common/phone';
import { TenantSettingsService } from '../tenant/tenant-settings.service';
import { logChange, rowToSync, serverClock, serverInsert, serverUpdate, toCol } from './row-store';

const MAX_CLOCK_SKEW_MS = 24 * 3600 * 1000;

/** Messages are governed by a single `message:send` permission; other entities use CRUD permissions. */
const permFor = (res: Resource, action: 'create' | 'update' | 'delete'): Permission =>
  (res === 'message' ? 'message:send' : `${res}:${action}`) as Permission;

export class UpgradeRequired extends Error {}

@Injectable()
export class SyncService {
  private log = new Logger('sync');
  constructor(private db: DbService, private wa: WhatsappService, private settings: TenantSettingsService) {}

  // ------------------------------------------------------------------ PUSH
  async push(tenantId: string, actor: Actor, req: { protocol: number; deviceId: string; mutations: Mutation[] }): Promise<PushResponse> {
    if (req.protocol !== SYNC_PROTOCOL) throw new UpgradeRequired();
    const afterCommit: Array<() => void> = [];
    const results = await this.db.tx(tenantId, async (c) => {
      const out: MutationResult[] = [];
      for (const m of req.mutations.slice(0, 200)) out.push(await this.applyIsolated(c, tenantId, actor, m, afterCommit));
      return out;
    });
    afterCommit.forEach((f) => f());
    return { results, serverTime: new Date().toISOString() };
  }

  /** Each mutation runs in a savepoint so one bad mutation cannot poison the batch. */
  private async applyIsolated(c: PoolClient, tenantId: string, actor: Actor, m: Mutation, after: Array<() => void>): Promise<MutationResult> {
    await c.query('savepoint m');
    try {
      const r = await this.applyMutation(c, tenantId, actor, m, after);
      await c.query('release savepoint m');
      return r;
    } catch (e) {
      await c.query('rollback to savepoint m');
      this.log.error(`mutation ${m.id} failed: ${(e as Error).message}`);
      return { id: m.id, status: 'rejected', reason: 'invalid' };
    }
  }

  /** Shared by /sync/push and REST writes. Server is authoritative for permissions + validation. */
  async applyMutation(c: PoolClient, tenantId: string, actor: Actor, m: Mutation, after: Array<() => void> = []): Promise<MutationResult> {
    const def = SYNC_ENTITIES[m.entity];
    if (!def) return { id: m.id, status: 'rejected', reason: 'unknown_entity' };
    // A12: server-written entities (stage history) are pull-only. Checked before the idempotency
    // insert so a retry gets the same answer instead of "duplicate".
    if (isReadOnlyEntity(m.entity)) return { id: m.id, status: 'rejected', reason: 'forbidden' };

    // Role-level gate, before anything else is looked at. Whether the actor may touch *this row*
    // depends on who owns it and is checked below; what we can say already is whether the role may
    // write this kind of row at all. Two reasons to do it here: a caller with no business writing
    // should not be told whether their payload parses, and a delete of a row this server has never
    // seen must not come back "applied" to someone who could never have deleted it.
    const coarse: Permission[] = m.op === 'delete'
      ? [permFor(def.resource, 'delete')]
      : [permFor(def.resource, 'create'), permFor(def.resource, 'update')];
    if (!coarse.some((perm) => can(actor.role, perm))) return { id: m.id, status: 'rejected', reason: 'forbidden' };

    // idempotency: a mutation id is applied at most once
    const ins = await c.query(`insert into applied_mutations(id, tenant_id) values($1,$2) on conflict do nothing`, [m.id, tenantId]);
    if (!ins.rowCount) return { id: m.id, status: 'duplicate' };

    if (parseHlc(m.hlc).wall > Date.now() + MAX_CLOCK_SKEW_MS) return { id: m.id, status: 'rejected', reason: 'clock' };
    serverClock.receive(m.hlc);

    let patch: Record<string, unknown> = m.op === 'delete' ? { deletedAt: new Date().toISOString() } : (m.patch ?? {});
    const allowed = Object.fromEntries(Object.entries(patch).filter(([k]) => def.writable.includes(k)));
    const parsed = def.schema.safeParse(allowed);
    if (!parsed.success) return { id: m.id, status: 'rejected', reason: 'invalid' };
    patch = parsed.data as Record<string, unknown>;

    if (m.entity === 'leads') {
      const settings = await this.settings.forClient(c, tenantId);
      // A14: store one spelling of a phone number, whatever the client typed.
      if ('phone' in patch) patch.phone = normalizePhone(patch.phone as string | null, settings.defaultRegion as never).value;
      // A16: stages are per-tenant data, so this is the only place that knows which are real.
      if ('stage' in patch && !settings.stages.includes(patch.stage as string)) {
        return { id: m.id, status: 'rejected', reason: 'invalid' };
      }
    }

    const res = def.resource;
    const ownerCol = camelToSnake(def.ownerField);
    const existing = (await c.query(`select * from ${def.table} where id = $1 for update`, [m.rowId])).rows[0];

    if (existing) {
      const oldOwner = existing[ownerCol] as string;
      const isDelete = !!patch.deletedAt;
      const perm = permFor(res, isDelete ? 'delete' : 'update');
      if (!canOnRow(actor, perm, oldOwner)) return { id: m.id, status: 'rejected', reason: 'forbidden' };
      const newOwner = patch[def.ownerField] as string | undefined;
      if (newOwner && newOwner !== oldOwner) {
        const reassign = res === 'lead' ? ('lead:reassign' as Permission) : permFor(res, 'update');
        if (!canOnRow(actor, reassign, oldOwner) || !canOnRow(actor, reassign, newOwner)) {
          return { id: m.id, status: 'rejected', reason: 'forbidden' };
        }
      }
      const current = rowToSync(m.entity, existing);
      const next = applyPatchLww(current, patch, m.hlc);
      const changed = Object.keys(next._clocks).filter((f) => next._clocks[f] !== current._clocks[f]);
      if (changed.length) {
        const sets = changed.map((f, i) => `${camelToSnake(f)} = $${i + 3}`);
        const vals = changed.map((f) => toCol(camelToSnake(f), next[f]));
        await c.query(
          `update ${def.table} set ${sets.join(', ')}, field_clocks = $1, updated_at = now() where id = $2`,
          [JSON.stringify(next._clocks), m.rowId, ...vals]);
        const owner = (next[def.ownerField] as string) ?? oldOwner;
        await logChange(c, tenantId, m.entity, m.rowId, oldOwner, owner);

        if (m.entity === 'leads') {
          // A12: one history row per stage change, with who moved it and when.
          if (changed.includes('stage')) {
            await this.recordStageChange(c, tenantId, m.rowId, current.stage as string | null, next.stage as string, actor.id, owner);
          }
          // History follows the lead: the new owner pulls it, the old owner gets a scope-delete.
          if (owner !== oldOwner) await this.reassignStageHistory(c, tenantId, m.rowId, owner);
        }
      }
      return { id: m.id, status: 'applied' };
    }

    // ---- create
    if (m.op === 'delete') return { id: m.id, status: 'applied' };
    const owner = (patch[def.ownerField] as string | undefined) ?? actor.id;
    if (!canOnRow(actor, permFor(res, 'create'), owner)) return { id: m.id, status: 'rejected', reason: 'forbidden' };

    // server-controlled fields are never taken from the client
    const serverFields = m.entity === 'messages' ? { direction: 'out', status: 'queued' } : {};
    const next = applyPatchLww({ id: m.rowId, _clocks: {} } as SyncRow, { ...patch, ...serverFields, [def.ownerField]: owner }, m.hlc);
    const fields = Object.keys(next._clocks);
    const cols = ['id', 'tenant_id', ...fields.map(camelToSnake), 'field_clocks'];
    const vals = [m.rowId, tenantId, ...fields.map((f) => toCol(camelToSnake(f), next[f])), JSON.stringify(next._clocks)];
    await c.query(`insert into ${def.table}(${cols.join(',')}) values(${vals.map((_, i) => `$${i + 1}`).join(',')})`, vals);
    await logChange(c, tenantId, m.entity, m.rowId, null, owner);
    if (m.entity === 'leads') {
      await this.recordStageChange(c, tenantId, m.rowId, null, (next.stage as string) ?? 'New', actor.id, owner);
    }
    if (m.entity === 'messages') after.push(() => this.wa.enqueue(tenantId, m.rowId));
    return { id: m.id, status: 'applied' };
  }

  /** A12 · Append-only; rows are never updated except to follow a reassignment. */
  private async recordStageChange(
    c: PoolClient, tenantId: string, leadId: string,
    fromStage: string | null, toStage: string, actorId: string, ownerId: string,
  ) {
    await serverInsert(c, tenantId, 'leadStageHistory', uuidv7(), {
      leadId, fromStage, toStage, actorId, at: new Date().toISOString(), ownerId,
    });
  }

  private async reassignStageHistory(c: PoolClient, tenantId: string, leadId: string, newOwner: string) {
    const rows = await c.query(`select id from lead_stage_history where lead_id = $1 and owner_id <> $2`, [leadId, newOwner]);
    for (const r of rows.rows) await serverUpdate(c, tenantId, 'leadStageHistory', r.id, { ownerId: newOwner });
  }


  // ------------------------------------------------------------------ PULL
  /**
   * Returns changes after `cursor` that the actor may see. Visibility is evaluated against the
   * *current* owner (visible -> send row) and the *previous* owner (lost visibility -> send scope-delete).
   */
  async pull(tenantId: string, actor: Actor, cursor: number, limit: number): Promise<PullResponse> {
    limit = Math.min(Math.max(limit || 500, 1), 1000);
    return this.db.tx(tenantId, async (c) => {
      const log = (await c.query(
        `select seq, entity, row_id, owner_before from change_log where seq > $1 order by seq limit $2`, [cursor, limit])).rows;
      if (!log.length) return { changes: [], nextCursor: cursor, hasMore: false };

      const latest = new Map<string, any>();            // current state is sent once per row
      const ownersSeen = new Map<string, Set<string>>(); // every owner this row had within the batch
      for (const l of log) {
        const k = `${l.entity}:${l.row_id}`;
        latest.set(k, l);
        if (!ownersSeen.has(k)) ownersSeen.set(k, new Set());
        if (l.owner_before) ownersSeen.get(k)!.add(l.owner_before);
        if (l.owner_after) ownersSeen.get(k)!.add(l.owner_after);
      }
      const byEntity = new Map<string, string[]>();
      for (const l of latest.values()) {
        if (!byEntity.has(l.entity)) byEntity.set(l.entity, []);
        byEntity.get(l.entity)!.push(l.row_id);
      }

      const changes: PulledChange[] = [];
      for (const [entity, ids] of byEntity) {
        const def = SYNC_ENTITIES[entity];
        if (!def) continue;
        const readPerm = `${def.resource}:read` as Permission;
        if (!visibleOwnerIds(actor, readPerm)) continue;
        const rows = (await c.query(`select * from ${def.table} where id = any($1)`, [ids])).rows;
        for (const r of rows) {
          const owner = r[camelToSnake(def.ownerField)] as string;
          const seen = [...(ownersSeen.get(`${entity}:${r.id}`) ?? [])];
          if (canOnRow(actor, readPerm, owner)) {
            changes.push({ entity, row: rowToSync(entity, r), deleted: !!r.deleted_at, reason: r.deleted_at ? 'tombstone' : undefined });
          } else if (seen.some((o) => canOnRow(actor, readPerm, o))) {
            changes.push({ entity, row: { id: r.id, _clocks: {} }, deleted: true, reason: 'scope' });
          }
        }
      }
      return { changes, nextCursor: log[log.length - 1].seq as number, hasMore: log.length === limit };
    });
  }

  /** REST list helper: rows visible to the actor (current owner scope). */
  async listVisible(c: PoolClient, entity: string, actor: Actor, opts: { limit: number; offset: number }) {
    const def = SYNC_ENTITIES[entity];
    const scope = visibleOwnerIds(actor, `${def.resource}:read` as Permission);
    if (!scope) return null;
    const ownerCol = camelToSnake(def.ownerField);
    const where = scope === 'all' ? 'deleted_at is null' : `deleted_at is null and ${ownerCol} = any($3)`;
    const params: unknown[] = [opts.limit, opts.offset, ...(scope === 'all' ? [] : [scope])];
    const rows = (await c.query(`select * from ${def.table} where ${where} order by updated_at desc limit $1 offset $2`, params)).rows;
    return rows.map((r) => rowToSync(entity, r));
  }
}
