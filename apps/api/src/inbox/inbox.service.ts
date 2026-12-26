import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { canOnRow, visibleOwnerIds, type Actor } from '@simplecrm/shared';
import { DbService } from '../db/db.service';

/** WhatsApp's customer service window: free-form replies only within 24 h of the last inbound. */
export const CSW_MS = 24 * 3_600_000;
export const INBOX_PAGE_MAX = 100;
const PREVIEW = 140;

export interface Thread {
  leadId: string;
  leadName: string;
  phone: string | null;
  ownerId: string;
  lastMessage: { id: string; direction: 'in' | 'out'; status: string; preview: string; createdAt: string };
  unread: number;
  lastInboundAt: string | null;
  windowOpen: boolean;
  windowClosesAt: string | null;
}

/** Keyset cursor over (last message time, lead id), so paging is stable while new messages arrive. */
export const encodeCursor = (at: string, leadId: string) => Buffer.from(JSON.stringify([at, leadId])).toString('base64url');
export function decodeCursor(c: string | undefined): [string, string] | null {
  if (!c) return null;
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString());
    if (Array.isArray(v) && v.length === 2 && !Number.isNaN(Date.parse(v[0])) && /^[0-9a-f-]{36}$/i.test(v[1])) return [v[0], v[1]];
  } catch { /* fall through */ }
  throw new BadRequestException({ error: 'validation_failed', message: 'invalid cursor' });
}

/**
 * C19 · Global inbox. A thread is visible exactly when its lead is: the same `message:read` scope
 * sync uses (own / team / all), applied to the lead's owner (A8).
 */
@Injectable()
export class InboxService {
  constructor(private db: DbService) {}

  private scope(actor: Actor) {
    const s = visibleOwnerIds(actor, 'message:read');
    if (!s) throw new ForbiddenException('missing permission message:read');
    return s;
  }

  async list(tenantId: string, actor: Actor, q: { cursor?: string; limit?: number; unreadOnly?: boolean }) {
    const scope = this.scope(actor);
    const limit = Math.min(Math.max(1, q.limit ?? 50), INBOX_PAGE_MAX);
    const after = decodeCursor(q.cursor);
    if (Array.isArray(scope) && !scope.length) return { threads: [] as Thread[], nextCursor: null };

    const params: unknown[] = [actor.id];
    const where: string[] = [];
    if (Array.isArray(scope)) { params.push(scope); where.push(`l.owner_id = any($${params.length}::uuid[])`); }
    if (after) { params.push(after[0], after[1]); where.push(`(t.last_at, t.lead_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`); }
    if (q.unreadOnly) where.push('u.unread > 0');
    params.push(limit + 1);

    const rows = await this.db.tx(tenantId, async (c) => (await c.query(`
      with t as (
        select m.lead_id, max(m.created_at) as last_at, max(m.created_at) filter (where m.direction = 'in') as last_in
          from messages m
         where m.deleted_at is null and m.lead_id is not null
         group by m.lead_id
      )
      select t.lead_id, t.last_at, t.last_in, l.name, l.phone, l.owner_id,
             lm.id as msg_id, lm.direction, lm.status, lm.body, lm.template_name, u.unread
        from t
        join leads l on l.id = t.lead_id and l.deleted_at is null
        left join conversation_reads r on r.lead_id = t.lead_id and r.user_id = $1
        cross join lateral (
          select id, direction, status, body, template_name from messages
           where lead_id = t.lead_id and deleted_at is null order by created_at desc, id desc limit 1) lm
        cross join lateral (
          select count(*)::int as unread from messages
           where lead_id = t.lead_id and deleted_at is null and direction = 'in'
             and created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)) u
       ${where.length ? 'where ' + where.join(' and ') : ''}
       order by t.last_at desc, t.lead_id desc
       limit $${params.length}`, params)).rows);

    const now = Date.now();
    const threads: Thread[] = rows.slice(0, limit).map((r) => {
      const lastIn = r.last_in ? new Date(r.last_in).getTime() : null;
      const text = r.body || (r.template_name ? `Template: ${r.template_name}` : '');
      return {
        leadId: r.lead_id, leadName: r.name, phone: r.phone, ownerId: r.owner_id,
        lastMessage: {
          id: r.msg_id, direction: r.direction, status: r.status,
          preview: text.length > PREVIEW ? text.slice(0, PREVIEW - 1) + '…' : text,
          createdAt: new Date(r.last_at).toISOString(),
        },
        unread: r.unread,
        lastInboundAt: lastIn ? new Date(lastIn).toISOString() : null,
        windowOpen: lastIn !== null && now - lastIn < CSW_MS,
        windowClosesAt: lastIn !== null ? new Date(lastIn + CSW_MS).toISOString() : null,
      };
    });
    const last = threads[threads.length - 1];
    return { threads, nextCursor: rows.length > limit && last ? encodeCursor(rows[limit - 1].last_at.toISOString(), last.leadId) : null };
  }

  /** Badge numbers: threads with anything unread, and unread inbound messages in total. */
  async unread(tenantId: string, actor: Actor) {
    const scope = this.scope(actor);
    if (Array.isArray(scope) && !scope.length) return { threads: 0, messages: 0 };
    const params: unknown[] = [actor.id];
    let ownerFilter = '';
    if (Array.isArray(scope)) { params.push(scope); ownerFilter = 'and l.owner_id = any($2::uuid[])'; }
    const [row] = await this.db.tx(tenantId, async (c) => (await c.query(`
      select count(distinct m.lead_id)::int as threads, count(*)::int as messages
        from messages m
        join leads l on l.id = m.lead_id and l.deleted_at is null ${ownerFilter}
        left join conversation_reads r on r.lead_id = m.lead_id and r.user_id = $1
       where m.deleted_at is null and m.direction = 'in'
         and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)`, params)).rows);
    return { threads: row.threads, messages: row.messages };
  }

  /** Marks a thread read up to `upTo` (default: its newest message). Never moves the marker back. */
  async markRead(tenantId: string, actor: Actor, leadId: string, upTo?: string) {
    if (upTo !== undefined && Number.isNaN(Date.parse(upTo))) throw new BadRequestException({ error: 'validation_failed', message: 'upTo must be a timestamp' });
    return this.db.tx(tenantId, async (c) => {
      const lead = (await c.query(`select owner_id from leads where id = $1 and deleted_at is null`, [leadId])).rows[0];
      if (!lead) throw new NotFoundException({ error: 'not_found', message: 'No such conversation.' });
      if (!canOnRow(actor, 'message:read', lead.owner_id)) throw new ForbiddenException();
      const { rows } = await c.query(`
        insert into conversation_reads (tenant_id, user_id, lead_id, last_read_at)
        select current_setting('app.tenant_id')::uuid, $1, $2,
               coalesce($3::timestamptz, (select max(created_at) from messages where lead_id = $2 and deleted_at is null), now())
        on conflict (tenant_id, user_id, lead_id) do update
           set last_read_at = greatest(conversation_reads.last_read_at, excluded.last_read_at)
        returning last_read_at`, [actor.id, leadId, upTo ?? null]);
      return { leadId, lastReadAt: new Date(rows[0].last_read_at).toISOString() };
    });
  }
}
