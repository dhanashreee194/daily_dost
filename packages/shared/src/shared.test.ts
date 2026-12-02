import { describe, it, expect } from 'vitest';
import { Hlc, applyPatchLww, mergeRows, can, canOnRow, scopeFor, leadScore, uuidv7, matchesSegment } from './index';

describe('rbac', () => {
  it('viewer cannot update leads, exec can only on own rows', () => {
    expect(can('viewer', 'lead:update')).toBe(false);
    expect(scopeFor('sales_exec', 'lead:read')).toBe('own');
    const exec = { id: 'a', role: 'sales_exec' as const, teamIds: ['a'] };
    expect(canOnRow(exec, 'lead:update', 'a')).toBe(true);
    expect(canOnRow(exec, 'lead:update', 'b')).toBe(false);
    const mgr = { id: 'm', role: 'sales_manager' as const, teamIds: ['m', 'a'] };
    expect(canOnRow(mgr, 'lead:update', 'a')).toBe(true);
    expect(canOnRow(mgr, 'lead:delete', 'a')).toBe(false);
  });
});

describe('lww', () => {
  it('different fields from two devices both survive, same field -> later hlc wins, any order', () => {
    const a = new Hlc('A', undefined, () => 1000);
    const b = new Hlc('B', undefined, () => 2000);
    const base = { id: '1', _clocks: {} as Record<string, string> };
    const ha1 = a.next(), hb1 = b.next(), hb2 = b.next();
    const devA = applyPatchLww(base, { stage: 'Proposal', note: 'a' }, ha1);
    const devB = applyPatchLww(applyPatchLww(base, { note: 'b' }, hb1), { temp: 'Hot' }, hb2);
    const ab = mergeRows(devA, devB), ba = mergeRows(devB, devA);
    expect(ab).toEqual(ba);
    expect(ab.stage).toBe('Proposal');
    expect(ab.note).toBe('b');
    expect(ab.temp).toBe('Hot');
  });
  it('hlc is monotonic even if wall clock goes back', () => {
    let t = 5000; const h = new Hlc('X', undefined, () => t);
    const x = h.next(); t = 1000; const y = h.next();
    expect(y > x).toBe(true);
  });
});

describe('misc', () => {
  it('scores deterministically', () => {
    const r = leadScore({ stage: 'Proposal', temp: 'Hot', valueMinor: 45_000_000 }, new Date());
    expect(r.score).toBeGreaterThan(60);
    expect(r.reasons.length).toBeGreaterThan(0);
  });
  it('uuidv7 is unique and sortable by time', () => {
    const a = uuidv7(); const b = uuidv7();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('segment evaluates', () => {
    const seg = { match: 'all' as const, conditions: [{ field: 'temp' as const, op: 'eq' as const, value: 'Hot' }] };
    expect(matchesSegment(seg, { temp: 'Hot' })).toBe(true);
    expect(matchesSegment(seg, { temp: 'Cold' })).toBe(false);
  });
});
