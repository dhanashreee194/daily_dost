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
  it('bulk inserts rows and replaces duplicate IDs within a batch', async () => {
    const adapter = new MemoryAdapter();
    await adapter.putRows('leads', [
      { id: 'one', _clocks: {}, name: 'first' },
      { id: 'two', _clocks: {}, name: 'other' },
      { id: 'one', _clocks: {}, name: 'last' },
    ]);

    expect(await adapter.getRow('leads', 'one')).toMatchObject({ name: 'last' });
    expect(await adapter.listRows('leads')).toHaveLength(2);
    expect(await adapter.getRow('contacts', 'one')).toBeUndefined();
  });

  it('applies a page atomically when an upsert fails after a deletion is staged', async () => {
    const adapter = new MemoryAdapter();
    await adapter.putRow('leads', { id: 'existing', _clocks: {}, name: 'keep until commit' });
    const invalidRow: SyncRow = { id: 'new', _clocks: {} };
    Object.defineProperty(invalidRow, 'id', {
      get() { throw new Error('bulk insert failed'); },
    });

    await expect(adapter.applyPageChanges(
      [{ entity: 'leads', row: invalidRow }],
      [{ entity: 'leads', id: 'existing' }],
    )).rejects.toThrow('bulk insert failed');

    expect(await adapter.getRow('leads', 'existing')).toMatchObject({ name: 'keep until commit' });
    expect(await adapter.getRow('leads', 'new')).toBeUndefined();
  });

  it('stores a pull page atomically while retaining merges and pending edits', async () => {
    class BulkTrackingAdapter extends MemoryAdapter {
      readonly pages: { upserts: { entity: string; row: SyncRow }[]; deletions: { entity: string; id: string }[] }[] = [];
      pendingForPull = false;
      readonly pendingMutation = {
        id: 'pending',
        entity: 'leads',
        rowId: 'local',
        op: 'upsert' as const,
        patch: { pendingField: 'pending' },
        hlc: '0000000000003-0000-local',
      };
      override async outboxAll() {
        return this.pendingForPull ? [this.pendingMutation] : super.outboxAll();
      }
      override async applyPageChanges(
        upserts: { entity: string; row: SyncRow }[],
        deletions: { entity: string; id: string }[],
      ) {
        this.pages.push({ upserts, deletions });
        await super.applyPageChanges(upserts, deletions);
      }
    }

    const adapter = new BulkTrackingAdapter();
    adapter.rows.set('leads:local', {
      id: 'local',
      _clocks: { localField: '0000000000001-0000-local' },
      localField: 'existing',
    });
    const response: PullResponse = {
      changes: [
        { entity: 'leads', row: { id: 'local', _clocks: { remoteField: '0000000000002-0000-server' }, remoteField: 'remote' }, deleted: false },
        { entity: 'leads', row: { id: 'local', _clocks: { laterField: '0000000000004-0000-server' }, laterField: 'later' }, deleted: false },
        { entity: 'leads', row: { id: 'removed', _clocks: {} }, deleted: true },
      ],
      nextCursor: 8,
      hasMore: false,
    };
    const transport: Transport = {
      async push(req) {
        return {
          results: req.mutations.map(({ id }) => ({ id, status: 'applied' as const })),
          serverTime: '',
        };
      },
      async pull() {
        adapter.pendingForPull = true;
        return response;
      },
    };
    const engine = new SyncEngine(adapter, transport, 'client');

    await engine.sync();

    expect(adapter.pages).toHaveLength(1);
    expect(adapter.pages[0].upserts).toHaveLength(1);
    expect(adapter.pages[0].deletions).toEqual([{ entity: 'leads', id: 'removed' }]);
    expect(await adapter.getRow('leads', 'local')).toMatchObject({
      localField: 'existing',
      remoteField: 'remote',
      laterField: 'later',
      pendingField: 'pending',
    });
    expect(await adapter.getRow('leads', 'removed')).toBeUndefined();
    expect(await adapter.metaGet('cursor')).toBe('8');
  });

  it('does not advance the cursor when a page transaction fails, and retries the same page', async () => {
    class FailingPageAdapter extends MemoryAdapter {
      failNextWrite = true;
      override async applyPageChanges(
        upserts: { entity: string; row: SyncRow }[],
        deletions: { entity: string; id: string }[],
      ) {
        if (this.failNextWrite) {
          this.failNextWrite = false;
          const stagedRows = new Map(this.rows);
          for (const { entity, id } of deletions) stagedRows.delete(`${entity}:${id}`);
          stagedRows.set('leads:staged-only', upserts[0].row);
          throw new Error('page transaction failed during insertion');
        }
        await super.applyPageChanges(upserts, deletions);
      }
    }

    const adapter = new FailingPageAdapter();
    await adapter.putRow('leads', { id: 'to-delete', _clocks: {}, name: 'preserve until commit' });
    await adapter.metaSet('cursor', '5');
    const cursors: number[] = [];
    const transport: Transport = {
      async push() { return { results: [], serverTime: '' }; },
      async pull(cursor) {
        cursors.push(cursor);
        return {
          changes: [
            { entity: 'leads', row: { id: 'to-delete', _clocks: {} }, deleted: true },
            { entity: 'leads', row: { id: 'one', _clocks: {}, name: 'row' }, deleted: false },
            { entity: 'leads', row: { id: 'two', _clocks: {}, name: 'row two' }, deleted: false },
          ],
          nextCursor: 9,
          hasMore: false,
        };
      },
    };
    const engine = new SyncEngine(adapter, transport, 'client');

    await expect(engine.sync()).rejects.toThrow('page transaction failed during insertion');
    expect(await adapter.metaGet('cursor')).toBe('5');
    expect(await adapter.getRow('leads', 'to-delete')).toMatchObject({ name: 'preserve until commit' });
    expect(await adapter.getRow('leads', 'one')).toBeUndefined();
    expect(await adapter.getRow('leads', 'two')).toBeUndefined();
    await engine.sync();

    expect(cursors).toEqual([5, 5]);
    expect(await adapter.metaGet('cursor')).toBe('9');
    expect(await adapter.getRow('leads', 'to-delete')).toBeUndefined();
    expect(await adapter.getRow('leads', 'one')).toMatchObject({ name: 'row' });
    expect(await adapter.getRow('leads', 'two')).toMatchObject({ name: 'row two' });
  });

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
});
