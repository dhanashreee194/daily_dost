import { describe, it, expect } from 'vitest';
import type { PullResponse, PushRequest, PushResponse, SyncRow } from '@simplecrm/shared';
import { applyPatchLww } from '@simplecrm/shared';
import { SyncEngine, type Transport } from './engine';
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
    const progress: unknown[] = [];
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

  it('waits for durable rejection handling before removing a rejected mutation', async () => {
    const storage = new MemoryAdapter();
    const mutation = {
      id: 'rejected-change',
      entity: 'leads',
      rowId: 'row-1',
      op: 'upsert' as const,
      patch: { name: 'Rejected' },
      hlc: '0000000000001-0000-device',
    };
    await storage.outboxAdd(mutation);
    const order: string[] = [];
    const transport: Transport = {
      push: async () => ({
        results: [{ id: mutation.id, status: 'rejected', reason: 'invalid' }],
        serverTime: new Date().toISOString(),
      }),
      pull: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
    };
    const engine = new SyncEngine(storage, transport, 'reject-device', {
      onRejected: async (rejected, reason) => {
        await Promise.resolve();
        order.push(`saved:${rejected.id}:${reason}`);
      },
    });

    await engine.sync();

    expect(order).toEqual(['saved:rejected-change:invalid']);
    expect(await storage.outboxAll()).toEqual([]);
  });

  it('keeps a rejected mutation queued if durable rejection handling fails', async () => {
    const storage = new MemoryAdapter();
    const mutation = {
      id: 'rejected-change',
      entity: 'leads',
      rowId: 'row-1',
      op: 'upsert' as const,
      patch: { name: 'Rejected' },
      hlc: '0000000000001-0000-device',
    };
    await storage.outboxAdd(mutation);
    const transport: Transport = {
      push: async () => ({
        results: [{ id: mutation.id, status: 'rejected', reason: 'invalid' }],
        serverTime: new Date().toISOString(),
      }),
      pull: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
    };
    const engine = new SyncEngine(storage, transport, 'reject-device', {
      onRejected: async () => { throw new Error('IndexedDB unavailable'); },
    });

    await expect(engine.sync()).rejects.toThrow('IndexedDB unavailable');
    expect(await storage.outboxAll()).toEqual([mutation]);
  });

  it('retries rejected edits with a new mutation ID and fresh HLC', async () => {
    const storage = new MemoryAdapter();
    const transport: Transport = {
      push: async () => { throw new TypeError('offline'); },
      pull: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
    };
    const engine = new SyncEngine(storage, transport, 'retry-device');
    const rejected = {
      id: 'original-change',
      entity: 'leads',
      rowId: 'row-1',
      op: 'upsert' as const,
      patch: { name: 'Recovered' },
      hlc: '0000000000001-0000-device',
    };

    const retryId = await engine.retryRejected(rejected, 'fresh-change');
    const queued = await storage.outboxAll();

    expect(retryId).toBe('fresh-change');
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      id: 'fresh-change',
      rowId: 'row-1',
      patch: { name: 'Recovered' },
    });
    expect(queued[0]?.hlc).not.toBe(rejected.hlc);
    expect((await storage.getRow('leads', 'row-1'))?.name).toBe('Recovered');
  });
});
