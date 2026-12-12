import { describe, it, expect } from 'vitest';
import type { PullResponse, PushRequest, PushResponse, SyncRow } from '@simplecrm/shared';
import { applyPatchLww } from '@simplecrm/shared';
import { SyncEngine, WriteBlocked, type Transport } from './engine';
import { MemoryAdapter } from './memory-adapter';

/** Minimal in-memory "server" implementing the same merge rule. */
class FakeServer implements Transport {
  rows = new Map<string, SyncRow>(); log: { seq: number; id: string }[] = []; seen = new Set<string>(); online = true;
  async push(req: PushRequest): Promise<PushResponse> {
    if (!this.online) throw new TypeError('offline');
    const results = req.mutations.map((m) => {
      if (this.seen.has(m.id)) return { id: m.id, status: 'duplicate' as const };
      this.seen.add(m.id);
      const cur = this.rows.get(m.rowId) ?? { id: m.rowId, _clocks: {} };
      this.rows.set(m.rowId, applyPatchLww(cur, m.patch ?? {}, m.hlc));
      this.log.push({ seq: this.log.length + 1, id: m.rowId });
      return { id: m.id, status: 'applied' as const };
    });
    return { results, serverTime: new Date().toISOString() };
  }
  async pull(cursor: number): Promise<PullResponse> {
    if (!this.online) throw new TypeError('offline');
    const ids = [...new Set(this.log.filter((l) => l.seq > cursor).map((l) => l.id))];
    return { changes: ids.map((id) => ({ entity: 'leads', row: this.rows.get(id)!, deleted: false })), nextCursor: this.log.length, hasMore: false };
  }
}

describe('SyncEngine', () => {
  it('queues offline, pushes on reconnect, merges across devices', async () => {
    const server = new FakeServer();
    const a = new SyncEngine(new MemoryAdapter(), server, 'devA');
    const b = new SyncEngine(new MemoryAdapter(), server, 'devB');

    server.online = false;
    const row = await a.create('leads', { name: 'Rahul', stage: 'New' });
    await a.mutate('leads', row.id, { stage: 'Proposal' });
    await expect(a.sync()).rejects.toThrow();
    expect(server.rows.size).toBe(0);

    server.online = true;
    await a.sync();
    await b.sync();
    expect(server.rows.get(row.id)?.stage).toBe('Proposal');

    // B edits a different field, A edits stage again; both survive
    await b.mutate('leads', row.id, { temp: 'Hot' });
    await a.mutate('leads', row.id, { stage: 'Negotiation' });
    await a.sync(); await b.sync(); await a.sync();
    const final = server.rows.get(row.id)!;
    expect(final.stage).toBe('Negotiation');
    expect(final.temp).toBe('Hot');
  });

  it('B3 · refuses local writes while canWrite says no, and changes nothing', async () => {
    const server = new FakeServer();
    const store = new MemoryAdapter();
    let reason: string | null = null;
    const a = new SyncEngine(store, server, 'devA', { canWrite: () => reason });
    const row = await a.create('leads', { name: 'Asha' });
    await a.sync();

    reason = 'Your offline session has ended.';
    await expect(a.mutate('leads', row.id, { stage: 'Won' })).rejects.toBeInstanceOf(WriteBlocked);
    await expect(a.create('leads', { name: 'Ghost' })).rejects.toThrow('Your offline session has ended.');
    expect((await store.getRow('leads', row.id))?.stage).toBeUndefined();
    expect(await store.outboxAll()).toHaveLength(0);

    reason = null;
    await a.mutate('leads', row.id, { stage: 'Won' });
    expect((await store.getRow('leads', row.id))?.stage).toBe('Won');
  });
});
