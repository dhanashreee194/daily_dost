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
