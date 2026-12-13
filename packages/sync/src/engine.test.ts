import { describe, it, expect, vi } from 'vitest';
import type { PullResponse, PushRequest, PushResponse, SyncRow } from '@simplecrm/shared';
import { applyPatchLww } from '@simplecrm/shared';
import { SyncEngine, type InitialSyncProgress, type Transport } from './engine';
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

  it('reports indeterminate progress across every page of the first sync', async () => {
    const progress: Array<InitialSyncProgress | null> = [];
    let page = 0;
    const transport: Transport = {
      push: async () => ({ results: [], serverTime: new Date().toISOString() }),
      pull: async () => {
        page++;
        return {
          changes: [{ entity: 'leads', row: { id: `row-${page}`, _clocks: {} }, deleted: false }],
          nextCursor: page,
          hasMore: page === 1,
        };
      },
    };
    const storage = new MemoryAdapter();
    const engine = new SyncEngine(storage, transport, 'progress-device', {
      onInitialSyncProgress: (value) => progress.push(value),
    });

    await engine.sync();

    expect(progress).toEqual([
      { pages: 0, records: 0, hasMore: true },
      { pages: 1, records: 1, hasMore: true },
      { pages: 2, records: 2, hasMore: false },
      null,
    ]);
    expect(await storage.metaGet('initialSyncComplete')).toBe('true');
  });

  it('does not report initial-sync progress after the initial pull is complete', async () => {
    const progress: Array<InitialSyncProgress | null> = [];
    const transport: Transport = {
      push: async () => ({ results: [], serverTime: new Date().toISOString() }),
      pull: async () => ({ changes: [], nextCursor: 1, hasMore: false }),
    };
    const storage = new MemoryAdapter();
    const engine = new SyncEngine(storage, transport, 'completed-device', {
      onInitialSyncProgress: (value) => progress.push(value),
    });

    await engine.sync();
    progress.length = 0;
    await engine.sync();

    expect(progress).toEqual([]);
    expect(await storage.metaGet('initialSyncComplete')).toBe('true');
  });

  it('clears displayed progress when the initial pull pauses on an error', async () => {
    const progress: Array<InitialSyncProgress | null> = [];
    const storage = new MemoryAdapter();
    const transport: Transport = {
      push: async () => ({ results: [], serverTime: new Date().toISOString() }),
      pull: async () => { throw new TypeError('offline'); },
    };
    const engine = new SyncEngine(storage, transport, 'paused-device', {
      onInitialSyncProgress: (value) => progress.push(value),
    });

    await expect(engine.sync()).rejects.toThrow('offline');

    expect(progress).toEqual([{ pages: 0, records: 0, hasMore: true }, null]);
    expect(await storage.metaGet('initialSyncComplete')).toBe('false');
  });

  it('dispatches a server wipe and does not apply the pull payload', async () => {
    const storage = new MemoryAdapter();
    const existing = { id: 'local-row', _clocks: {}, name: 'Private local data' };
    await storage.putRow('leads', existing);
    const onWipe = vi.fn();
    const progress: Array<InitialSyncProgress | null> = [];
    const transport: Transport = {
      push: async () => ({ results: [], serverTime: new Date().toISOString() }),
      pull: async () => ({
        changes: [{ entity: 'leads', row: { id: 'server-row', _clocks: {} }, deleted: false }],
        nextCursor: 99,
        hasMore: false,
        wipe: true,
        protocol: 1,
        serverTime: new Date().toISOString(),
      }),
    };
    const engine = new SyncEngine(storage, transport, 'wipe-device', {
      onWipe,
      onInitialSyncProgress: (value) => progress.push(value),
    });

    await engine.sync();

    expect(onWipe).toHaveBeenCalledOnce();
    expect(progress).toEqual([{ pages: 0, records: 0, hasMore: true }, null]);
    expect(await storage.getRow('leads', existing.id)).toEqual(existing);
    expect(await storage.getRow('leads', 'server-row')).toBeUndefined();
    expect(await storage.metaGet('cursor')).toBeUndefined();
  });

});
