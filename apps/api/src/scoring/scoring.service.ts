import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { canOnRow, DEFAULT_STAGES, enhancedLeadScore, SERVER_SCORE_MARGIN, type Actor } from '@simplecrm/shared';
import type { PoolClient } from 'pg';
import { DbService } from '../db/db.service';

const DAY = 86_400_000;
/** A stored score older than this is recomputed when someone opens the lead. */
const STALE_MS = 36 * 3_600_000;

/**
 * Everything the score needs for every lead in the tenant, in one pass. Pass a lead id to get just
 * that lead. Signals come from the last 30 days at most, so the cost stays flat as history grows.
 */
const SIGNALS_SQL = `
  select l.id, l.stage, l.temp, l.value_minor, l.created_at,
         greatest(m.last_at, n.contact_at) as last_contact_at,
         coalesce(t.overdue, 0) as overdue, coalesce(m.in7, 0) as in7,
         coalesce(m.in30, 0) as in30, coalesce(m.out30, 0) as out30,
         coalesce(n.n14, 0) + coalesce(t.done14, 0) as activity14,
         s.at as stage_at, s.from_stage, s.to_stage
    from leads l
    left join (select lead_id, max(created_at) as last_at,
                      count(*) filter (where direction = 'in' and created_at > now() - interval '7 days')::int as in7,
                      count(*) filter (where direction = 'in' and created_at > now() - interval '30 days')::int as in30,
                      count(*) filter (where direction = 'out' and created_at > now() - interval '30 days')::int as out30
                 from messages where deleted_at is null and lead_id is not null group by lead_id) m on m.lead_id = l.id
    left join (select lead_id, max(created_at) filter (where kind in ('call', 'meeting')) as contact_at,
                      count(*) filter (where created_at > now() - interval '14 days')::int as n14
                 from notes where deleted_at is null and lead_id is not null group by lead_id) n on n.lead_id = l.id
    left join (select lead_id,
                      count(*) filter (where status = 'open' and due_at < now())::int as overdue,
                      count(*) filter (where status = 'done' and updated_at > now() - interval '14 days')::int as done14
                 from tasks where deleted_at is null and lead_id is not null group by lead_id) t on t.lead_id = l.id
    left join lateral (select at, from_stage, to_stage from lead_stage_history h
                        where h.lead_id = l.id and h.deleted_at is null order by at desc limit 1) s on true
   where l.deleted_at is null and ($1::uuid is null or l.id = $1::uuid)`;

type SignalRow = {
  id: string; stage: string; temp: string; value_minor: number; created_at: Date; last_contact_at: Date | null;
  overdue: number; in7: number; in30: number; out30: number; activity14: number;
  stage_at: Date | null; from_stage: string | null; to_stage: string | null;
};

const order = (stage: string | null) => (stage ? DEFAULT_STAGES.indexOf(stage as (typeof DEFAULT_STAGES)[number]) : -1);

export function scoreRow(r: SignalRow, now = new Date()) {
  const since = (d: Date | null) => (d ? Math.floor((now.getTime() - new Date(d).getTime()) / DAY) : null);
  const movedRecently = !!r.stage_at && now.getTime() - new Date(r.stage_at).getTime() <= 7 * DAY;
  return enhancedLeadScore(
    {
      stage: r.stage, temp: r.temp, valueMinor: Number(r.value_minor ?? 0),
      lastContactAt: r.last_contact_at ? new Date(r.last_contact_at).toISOString() : null,
      overdueTasks: r.overdue, inboundLast7d: r.in7,
    },
    {
      daysInStage: since(r.stage_at ?? r.created_at),
      movedForwardLast7d: movedRecently && order(r.to_stage) > order(r.from_stage) && r.to_stage !== 'Lost',
      inbound30d: r.in30, outbound30d: r.out30, activity14d: r.activity14, ageDays: since(r.created_at),
    },
    now,
  );
}

@Injectable()
export class ScoringService {
  constructor(private db: DbService) {}

  private async scoreAndStore(c: PoolClient, leadId: string | null) {
    const rows = (await c.query<SignalRow>(SIGNALS_SQL, [leadId])).rows;
    const now = new Date();
    const scored = rows.map((r) => ({ id: r.id, ...scoreRow(r, now) }));
    // One statement per 1,000 leads: a 50 k-lead tenant is 50 round trips, not 50 000.
    for (let i = 0; i < scored.length; i += 1000) {
      const chunk = scored.slice(i, i + 1000);
      await c.query(
        `insert into lead_scores (tenant_id, lead_id, score, baseline, reasons, computed_at)
         select current_setting('app.tenant_id')::uuid, x.id, x.score, x.baseline, x.reasons, now()
           from jsonb_to_recordset($1::jsonb) as x(id uuid, score int, baseline int, reasons jsonb)
         on conflict (tenant_id, lead_id) do update
            set score = excluded.score, baseline = excluded.baseline, reasons = excluded.reasons, computed_at = excluded.computed_at`,
        [JSON.stringify(chunk.map(({ id, score, baseline, reasons }) => ({ id, score, baseline, reasons })))],
      );
    }
    return scored;
  }

  /** Rescores every live lead in one tenant. Used by the nightly job and by the admin button. */
  async scoreTenant(tenantId: string): Promise<number> {
    return (await this.db.tx(tenantId, (c) => this.scoreAndStore(c, null))).length;
  }

  /** Every tenant, one after another; one tenant failing does not stop the rest. */
  async scoreAllTenants(onError: (tenantId: string, e: unknown) => void = () => undefined) {
    let tenants = 0;
    let leads = 0;
    for (const { id } of await this.db.query<{ id: string }>('select id from tenants order by id')) {
      try { leads += await this.scoreTenant(id); tenants++; } catch (e) { onError(id, e); }
    }
    return { tenants, leads };
  }

  /** The score for one lead, from the nightly batch, or worked out now if that is missing or old. */
  async forLead(tenantId: string, actor: Actor, leadId: string) {
    return this.db.tx(tenantId, async (c) => {
      const lead = (await c.query(`select owner_id from leads where id = $1 and deleted_at is null`, [leadId])).rows[0];
      if (!lead) throw new NotFoundException({ error: 'not_found', message: 'No such lead.' });
      if (!canOnRow(actor, 'lead:read', lead.owner_id)) throw new ForbiddenException();
      const stored = (await c.query(`select score, baseline, reasons, computed_at from lead_scores where lead_id = $1`, [leadId])).rows[0];
      if (stored && Date.now() - new Date(stored.computed_at).getTime() < STALE_MS) {
        return { leadId, score: stored.score, baseline: stored.baseline, adjustment: stored.score - stored.baseline,
          margin: SERVER_SCORE_MARGIN, reasons: stored.reasons as string[], computedAt: new Date(stored.computed_at).toISOString(), source: 'nightly' as const };
      }
      const [s] = await this.scoreAndStore(c, leadId);
      return { leadId, score: s.score, baseline: s.baseline, adjustment: s.adjustment, margin: SERVER_SCORE_MARGIN,
        reasons: s.reasons, computedAt: new Date().toISOString(), source: 'live' as const };
    });
  }
}
