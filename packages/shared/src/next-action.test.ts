import { describe, expect, it } from 'vitest';
import { ruleNextActions, SIGNAL_NAMES, type LeadSignals } from './next-action';

const base: LeadSignals = {
  stage: 'Proposal', closed: false, temp: 'Warm', valueMinor: 0, currency: 'INR', daysSinceContact: 1,
  unansweredInbound: false, hoursSinceInbound: null, daysInStage: 3, overdueTasks: 0, hasNextAction: true, ageDays: 20,
};
const run = (p: Partial<LeadSignals>) => ruleNextActions({ ...base, ...p });

describe('C21 · next best action (rules)', () => {
  it('suggests nothing for a closed lead or one that is on track', () => {
    expect(run({ closed: true, unansweredInbound: true })).toEqual([]);
    expect(run({})).toEqual([]);
  });

  it('puts an unanswered customer first, more urgently near the 24-hour window', () => {
    const [first] = run({ unansweredInbound: true, hoursSinceInbound: 21, overdueTasks: 2, daysSinceContact: 30 });
    expect(first).toMatchObject({ action: 'reply', signal: 'unanswered_inbound', priority: 100 });
    expect(first.why).toMatch(/21 hours/);
  });

  it('chases a quiet lead sooner when it is hot, and says how long it has been', () => {
    expect(run({ temp: 'Hot', daysSinceContact: 2 })[0]).toMatchObject({ action: 'call', signal: 'last_contact' });
    expect(run({ temp: 'Warm', daysSinceContact: 2 })).toEqual([]);
    expect(run({ temp: 'Warm', daysSinceContact: 6 })[0].why).toBe('No contact for 6 days.');
  });

  it('flags overdue tasks, a stalled stage and a missing next step, citing each', () => {
    const r = run({ overdueTasks: 1, daysInStage: 20, hasNextAction: false });
    expect(r.map((a) => a.signal)).toEqual(['overdue_tasks', 'stage_age', 'no_next_action']);
    expect(r[1].why).toBe('It has been in Proposal for 20 days.');
  });

  it('asks for first contact on a lead nobody has touched', () => {
    expect(run({ daysSinceContact: null, ageDays: 3 })[0]).toMatchObject({ action: 'call', title: 'Make first contact' });
    expect(run({ daysSinceContact: null, ageDays: 0 })[0]).toMatchObject({ action: 'qualify', signal: 'new_lead' });
  });

  it('gives at most three, one per kind, and only cites known signals', () => {
    const r = run({ unansweredInbound: true, hoursSinceInbound: 2, overdueTasks: 3, daysSinceContact: 40, daysInStage: 60, hasNextAction: false, temp: 'Hot' });
    expect(r).toHaveLength(3);
    expect(new Set(r.map((a) => a.action)).size).toBe(3);
    expect(r.every((a) => (SIGNAL_NAMES as readonly string[]).includes(a.signal))).toBe(true);
  });
});
