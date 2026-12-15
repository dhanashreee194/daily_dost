import { describe, expect, it } from 'vitest';
import { DEFAULT_STAGES } from './entities';
import { enhancedLeadScore, leadScore, SERVER_SCORE_MARGIN, type ServerSignals } from './scoring';

const NOW = new Date('2026-12-15T06:00:00Z');
const quiet: ServerSignals = { daysInStage: 5, movedForwardLast7d: false, inbound30d: 0, outbound30d: 0, activity14d: 0, ageDays: 10 };

describe('C22 · server-enhanced lead score', () => {
  it('never moves more than the margin away from the offline baseline (2,000 random leads)', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let i = 0; i < 2000; i++) {
      const input = {
        stage: DEFAULT_STAGES[rnd(DEFAULT_STAGES.length)], temp: ['Hot', 'Warm', 'Cold'][rnd(3)],
        valueMinor: rnd(20_000_000), lastContactAt: rnd(2) ? new Date(NOW.getTime() - rnd(40) * 86_400_000).toISOString() : null,
        overdueTasks: rnd(4), inboundLast7d: rnd(3),
      };
      const sig: ServerSignals = {
        daysInStage: rnd(2) ? rnd(120) : null, movedForwardLast7d: !!rnd(2), inbound30d: rnd(6), outbound30d: rnd(10),
        activity14d: rnd(8), ageDays: rnd(2) ? rnd(400) : null,
      };
      const r = enhancedLeadScore(input, sig, NOW);
      expect(r.baseline).toBe(leadScore(input, NOW).score);
      expect(Math.abs(r.score - r.baseline)).toBeLessThanOrEqual(SERVER_SCORE_MARGIN);
      expect(r.adjustment).toBe(r.score - r.baseline);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
    }
  });

  it('adds nothing when the server knows nothing more', () => {
    const r = enhancedLeadScore({ stage: 'Interested', temp: 'Warm', valueMinor: 0 }, quiet, NOW);
    expect(r.adjustment).toBe(0);
    expect(r.reasons).toEqual(leadScore({ stage: 'Interested', temp: 'Warm', valueMinor: 0 }, NOW).reasons);
  });

  it('explains every point it adds or takes away', () => {
    const up = enhancedLeadScore({ stage: 'Proposal', temp: 'Warm', valueMinor: 0 },
      { ...quiet, movedForwardLast7d: true, inbound30d: 3, outbound30d: 4, activity14d: 5 }, NOW);
    expect(up.adjustment).toBe(12); // 5 + 5 + 4 = 14, capped at the margin
    expect(up.reasons.join(' | ')).toMatch(/Moved forward this week \(\+5\).*Replies to most messages \(\+5\).*Team active/);

    const down = enhancedLeadScore({ stage: 'New', temp: 'Warm', valueMinor: 0 },
      { ...quiet, daysInStage: 40, outbound30d: 4, ageDays: 120 }, NOW);
    expect(down.adjustment).toBe(-12); // -6 - 6 - 4 = -16, capped
    expect(down.reasons.join(' | ')).toMatch(/Stuck in New for 40 days \(-6\).*No reply to 4 messages.*Open 90\+ days/);
  });

  it('leaves won and lost deals exactly where the device puts them', () => {
    const busy: ServerSignals = { ...quiet, movedForwardLast7d: true, inbound30d: 9, activity14d: 9 };
    expect(enhancedLeadScore({ stage: 'Won', temp: 'Cold', valueMinor: 0 }, busy, NOW)).toMatchObject({ score: 100, adjustment: 0 });
    expect(enhancedLeadScore({ stage: 'Lost', temp: 'Hot', valueMinor: 0 }, busy, NOW)).toMatchObject({ score: 0, adjustment: 0 });
  });
});
