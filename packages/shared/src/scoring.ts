/** Deterministic, explainable lead score that works fully offline. 0..100 */
export interface ScoreInput {
  stage: string;
  temp: string;
  valueMinor: number;
  lastContactAt?: string | null;
  overdueTasks?: number;
  inboundLast7d?: number;
}
export interface ScoreResult { score: number; reasons: string[] }

const STAGE_POINTS: Record<string, number> = {
  New: 5, Talking: 15, Interested: 28, Proposal: 40, Negotiation: 52, Won: 100, Lost: 0,
};

export function leadScore(l: ScoreInput, now: Date = new Date()): ScoreResult {
  if (l.stage === 'Won') return { score: 100, reasons: ['Deal won'] };
  if (l.stage === 'Lost') return { score: 0, reasons: ['Deal lost'] };
  const reasons: string[] = [];
  let s = STAGE_POINTS[l.stage] ?? 5;
  reasons.push(`Stage ${l.stage} (+${s})`);

  const temp = l.temp === 'Hot' ? 20 : l.temp === 'Warm' ? 10 : 0;
  if (temp) { s += temp; reasons.push(`${l.temp} lead (+${temp})`); }

  if (l.valueMinor >= 10_000_000) { s += 10; reasons.push('High deal value (+10)'); }
  else if (l.valueMinor >= 2_000_000) { s += 5; reasons.push('Medium deal value (+5)'); }

  if (l.inboundLast7d && l.inboundLast7d > 0) { s += 12; reasons.push('Customer messaged this week (+12)'); }

  if (l.lastContactAt) {
    const days = (now.getTime() - new Date(l.lastContactAt).getTime()) / 86_400_000;
    if (days <= 3) { s += 8; reasons.push('Contacted in last 3 days (+8)'); }
    else if (days > 14) { s -= 12; reasons.push('No contact for 14+ days (-12)'); }
  }
  if (l.overdueTasks) { s -= Math.min(15, l.overdueTasks * 5); reasons.push(`${l.overdueTasks} overdue task(s)`); }
  return { score: Math.max(0, Math.min(99, Math.round(s))), reasons };
}

/**
 * C22 · Server-enhanced score. The server sees history a phone may not hold (30 days of messages,
 * stage moves, team activity), and adds a bounded adjustment to the same baseline the device
 * computes offline. The adjustment never exceeds SERVER_SCORE_MARGIN either way, so the number a
 * rep sees offline and the one the server stores can never disagree by more than that.
 */
export const SERVER_SCORE_MARGIN = 12;

export interface ServerSignals {
  daysInStage: number | null;
  /** The last stage move happened in the last 7 days and went forward. */
  movedForwardLast7d: boolean;
  inbound30d: number;
  outbound30d: number;
  /** Notes written and tasks completed on the lead in the last 14 days. */
  activity14d: number;
  ageDays: number | null;
}
export interface EnhancedScore extends ScoreResult { baseline: number; adjustment: number }

const EARLY_STAGES = new Set(['New', 'Talking']);

export function enhancedLeadScore(input: ScoreInput, sig: ServerSignals, now: Date = new Date()): EnhancedScore {
  const base = leadScore(input, now);
  if (input.stage === 'Won' || input.stage === 'Lost') return { ...base, baseline: base.score, adjustment: 0 };
  const extra: string[] = [];
  let adj = 0;
  const add = (n: number, why: string) => { adj += n; extra.push(`${why} (${n > 0 ? '+' : ''}${n})`); };

  if (sig.movedForwardLast7d) add(5, 'Moved forward this week');
  else if (sig.daysInStage !== null && sig.daysInStage > 21) add(-6, `Stuck in ${input.stage} for ${sig.daysInStage} days`);
  if (sig.inbound30d > 0 && sig.inbound30d * 2 >= sig.outbound30d) add(5, 'Replies to most messages');
  else if (sig.outbound30d >= 3 && sig.inbound30d === 0) add(-6, `No reply to ${sig.outbound30d} messages this month`);
  if (sig.activity14d >= 3) add(4, 'Team active on it in the last 2 weeks');
  if (sig.ageDays !== null && sig.ageDays > 90 && EARLY_STAGES.has(input.stage)) add(-4, 'Open 90+ days at an early stage');

  const adjustment = Math.max(-SERVER_SCORE_MARGIN, Math.min(SERVER_SCORE_MARGIN, adj));
  const score = Math.max(0, Math.min(99, base.score + adjustment));
  return { score, baseline: base.score, adjustment: score - base.score, reasons: [...base.reasons, ...extra] };
}
