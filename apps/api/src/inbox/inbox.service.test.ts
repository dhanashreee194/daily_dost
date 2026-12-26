import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './inbox.service';

describe('C19 · inbox cursor', () => {
  it('round-trips the last message time and lead id', () => {
    const c = encodeCursor('2026-12-18T10:00:00.000Z', '0193f4a2-7c1e-7d3a-9b2c-1f2e3d4c5b6a');
    expect(decodeCursor(c)).toEqual(['2026-12-18T10:00:00.000Z', '0193f4a2-7c1e-7d3a-9b2c-1f2e3d4c5b6a']);
    expect(decodeCursor(undefined)).toBeNull();
  });
  it('refuses anything else with a 400', () => {
    for (const bad of ['nonsense', Buffer.from('[1,2]').toString('base64url'), Buffer.from('["x","y"]').toString('base64url')]) {
      expect(() => decodeCursor(bad)).toThrow(/invalid cursor/);
    }
  });
});
