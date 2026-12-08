import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

const TTL_MS = 30_000;

/**
 * A7 · Who reports to whom, cached.
 *
 * `team` scope means "this user and everyone below them", at any depth: a regional manager over
 * area managers over reps. That is a recursive query, and it used to run on every single request
 * including every sync pull. It is cached per user for 30 s and dropped whenever the hierarchy
 * changes, so a reassignment is visible within one request rather than after a redeploy.
 *
 * The user's own row is still read on every request — deactivation has to take effect immediately,
 * and that is a single indexed lookup.
 */
@Injectable()
export class TeamsService {
  private cache = new Map<string, { ids: string[]; at: number }>();

  /** Call after anything that changes `users.manager_id`, or adds or removes a user. */
  invalidate(tenantId?: string) {
    if (!tenantId) return this.cache.clear();
    for (const key of this.cache.keys()) if (key.startsWith(`${tenantId}:`)) this.cache.delete(key);
  }

  async teamIds(c: PoolClient, tenantId: string, userId: string): Promise<string[]> {
    const key = `${tenantId}:${userId}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.ids;

    const rows = (await c.query<{ id: string }>(
      `with recursive team as (
         select id from users where id = $1
         union
         select u.id from users u join team t on u.manager_id = t.id)
       select id from team`, [userId])).rows;
    const ids = rows.map((r) => r.id);
    this.cache.set(key, { ids, at: Date.now() });
    return ids;
  }

  /** Test seam: how many entries are live. */
  get size() { return this.cache.size; }
}
