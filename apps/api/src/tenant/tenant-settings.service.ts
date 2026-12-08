import { BadRequestException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  DEFAULT_TENANT_SETTINGS, resolveTenantSettings, tenantSettingsPatchSchema, validateSettingsPatch,
  type TenantSettings,
} from '@simplecrm/shared';
import { DbService } from '../db/db.service';

const TTL_MS = 30_000;

/**
 * A16 · Reads and writes a tenant's configuration.
 *
 * Settings are read on nearly every write (a lead's stage is checked against them), so they are
 * cached for 30 s per tenant and the cache is dropped the moment they change. The cache is
 * per-process: with several API instances a change can take up to TTL_MS to reach all of them,
 * which is acceptable for stage lists and is noted in the admin screen.
 */
@Injectable()
export class TenantSettingsService {
  private cache = new Map<string, { value: TenantSettings; at: number }>();

  constructor(private db: DbService) {}

  invalidate(tenantId: string) { this.cache.delete(tenantId); }

  /** Inside an existing transaction (the sync push path). */
  async forClient(c: PoolClient, tenantId: string): Promise<TenantSettings> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const row = (await c.query(`select settings from tenants where id = $1`, [tenantId])).rows[0];
    const value = resolveTenantSettings(row?.settings);
    this.cache.set(tenantId, { value, at: Date.now() });
    return value;
  }

  async get(tenantId: string): Promise<TenantSettings> {
    return this.db.tx(tenantId, (c) => this.forClient(c, tenantId));
  }

  /**
   * Applies a partial update. Rejects a change that would strand leads in a stage that no longer
   * exists — the one mistake that silently empties a column of the pipeline for everybody.
   */
  async update(tenantId: string, actorId: string, patch: unknown): Promise<TenantSettings> {
    const shape = tenantSettingsPatchSchema.safeParse(patch);
    if (!shape.success) throw new BadRequestException({ error: 'validation_failed', issues: shape.error.issues });

    return this.db.tx(tenantId, async (c) => {
      const current = await this.forClient(c, tenantId);
      const inUse = shape.data.stages
        ? (await c.query<{ stage: string }>(
            `select distinct stage from leads where tenant_id = $1 and deleted_at is null`, [tenantId])).rows.map((r) => r.stage)
        : [];
      const problems = validateSettingsPatch(current, shape.data, inUse);
      if (problems.length) throw new BadRequestException({ error: 'settings_invalid', problems });

      const next = { ...current, ...shape.data };
      await c.query(`update tenants set settings = $2 where id = $1`, [tenantId, JSON.stringify(next)]);
      await c.query(
        `insert into audit_log(tenant_id, user_id, action, target, meta) values($1,$2,'settings.update','tenant',$3)`,
        [tenantId, actorId, JSON.stringify({ changed: Object.keys(shape.data) })]);
      this.cache.set(tenantId, { value: resolveTenantSettings(next), at: Date.now() });
      return resolveTenantSettings(next);
    });
  }

  /** Defaults, for a client that has never reached the server. */
  static defaults(): TenantSettings { return DEFAULT_TENANT_SETTINGS; }
}
