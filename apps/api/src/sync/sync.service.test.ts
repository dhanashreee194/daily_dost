import { BadRequestException, HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { pullQuerySchema, SyncController } from './sync.controller';
import { ResyncRequired, SyncService, UpgradeRequired } from './sync.service';

const actor = { id: '11111111-1111-1111-1111-111111111111', role: 'owner' as const, teamIds: [] };

function makeService(
  query: ReturnType<typeof vi.fn>,
  stateRows: { compacted_through_seq: number | string }[] = [],
  requestRows: { request_id: string }[] = [],
) {
  const db = {
    tx: vi.fn(async (_tenantId: string, fn: (c: { query: typeof query }) => Promise<unknown>) =>
      fn({
        query: (async (sql: string, params?: unknown[]) => {
          if (sql.includes('from sync_tenant_state')) return { rows: stateRows };
          if (sql.includes('select request_id from sync_resync_requests')) return { rows: requestRows };
          return query(sql, params);
        }) as typeof query,
      })),
  };
  return new SyncService(db as never, {} as never, {} as never);
}

describe('A20 · sync pull pagination', () => {
  it('accepts documented cursor and limit defaults', () => {
    expect(pullQuerySchema.parse({}).cursor).toBe(0);
    expect(pullQuerySchema.parse({}).limit).toBe(500);
  });

  it('rejects an invalid cursor', () => {
    expect(() => pullQuerySchema.parse({ cursor: '-1' })).toThrow();
    expect(() => pullQuerySchema.parse({ cursor: '1.5' })).toThrow();
    expect(() => pullQuerySchema.parse({ cursor: 'abc' })).toThrow();
  });

  it('rejects limits outside 1–1000', () => {
    expect(() => pullQuerySchema.parse({ limit: '0' })).toThrow();
    expect(() => pullQuerySchema.parse({ limit: '-1' })).toThrow();
    expect(() => pullQuerySchema.parse({ limit: '1001' })).toThrow();
    expect(() => pullQuerySchema.parse({ limit: '1.5' })).toThrow();
  });

  it('rejects invalid values directly in the service', async () => {
    const query = vi.fn();
    const service = makeService(query);
    await expect(service.pull('tenant', actor, -1, 500)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.pull('tenant', actor, 1.5, 500)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.pull('tenant', actor, Number.MAX_SAFE_INTEGER + 1, 500)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.pull('tenant', actor, 0, 0)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.pull('tenant', actor, 0, 1001)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an unsafe cursor in the query schema', () => {
    expect(() => pullQuerySchema.parse({ cursor: String(Number.MAX_SAFE_INTEGER + 1) })).toThrow();
  });

  it('returns an empty pull result without advancing the cursor', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query);

    const page = await service.pull('tenant', actor, 42, 500);
    expect(page).toMatchObject({
      changes: [],
      nextCursor: 42,
      hasMore: false,
    });
  });

  it('returns hasMore=false at an exact page boundary', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 1, entity: 'leads', row_id: '11111111-1111-1111-1111-111111111111', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
          { seq: 2, entity: 'leads', row_id: '22222222-2222-2222-2222-222222222222', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query);

    const page = await service.pull('tenant', actor, 0, 2);
    expect(page.nextCursor).toBe(2);
    expect(page.hasMore).toBe(false);
  });

  it('returns hasMore=true and advances only to the retained page', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 11, entity: 'leads', row_id: '11111111-1111-1111-1111-111111111111', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
          { seq: 12, entity: 'leads', row_id: '22222222-2222-2222-2222-222222222222', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
          { seq: 13, entity: 'leads', row_id: '33333333-3333-3333-3333-333333333333', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query);

    const page = await service.pull('tenant', actor, 10, 2);
    expect(page.nextCursor).toBe(12);
    expect(page.hasMore).toBe(true);
    expect(query.mock.calls[1][1]).toEqual(['tenant', 10, 3]);
  });

  it('returns hasMore=false for a partial final page', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 21, entity: 'leads', row_id: '11111111-1111-1111-1111-111111111111', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query);

    const page = await service.pull('tenant', actor, 20, 2);
    expect(page.nextCursor).toBe(21);
    expect(page.hasMore).toBe(false);
  });

  it('uses limit + 1 in the database query and excludes the lookahead sequence', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 31, entity: 'leads', row_id: '11111111-1111-1111-1111-111111111111', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
          { seq: 32, entity: 'leads', row_id: '22222222-2222-2222-2222-222222222222', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
          { seq: 33, entity: 'leads', row_id: '33333333-3333-3333-3333-333333333333', owner_before: null, owner_after: '11111111-1111-1111-1111-111111111111' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query);

    const page = await service.pull('tenant', actor, 30, 2);
    expect(query.mock.calls[1][1]).toEqual(['tenant', 30, 3]);
    expect(page.nextCursor).toBe(32);
    expect(page.nextCursor).not.toBe(33);
    expect(page.hasMore).toBe(true);
  });

  it('requires a rebuild when the stored cursor precedes the compacted floor', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] });
    const service = makeService(query, [{ compacted_through_seq: '51' }]);

    const error = await service.pull('tenant', actor, 50, 500, undefined, 'device-1').catch((caught) => caught);
    expect(error).toBeInstanceOf(ResyncRequired);
    expect(error).toMatchObject({ baseCursor: 51, resyncId: expect.any(String) });
  });

  it('requires an app update rather than sending an unsupported 410 to legacy clients', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] });
    const service = makeService(query, [{ compacted_through_seq: 51 }]);

    const error = await service.pull('tenant', actor, 50, 500).catch((caught) => caught);
    expect(error).toBeInstanceOf(UpgradeRequired);
    expect(error.body.message).toBe('Update the app to safely rebuild its local sync cache.');
  });

  it('maps stale cursor responses to HTTP 410', async () => {
    const requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const controller = new SyncController({
      pull: vi.fn().mockRejectedValue(new ResyncRequired(51, requestId)),
    } as never);

    const error = await controller.pull(
      { tenantId: 'tenant', actor } as never,
      '50',
      '500',
      undefined,
      'device-1',
    ).catch((caught) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(410);
    expect(error.getResponse()).toMatchObject({ error: 'resync_required', baseCursor: 51, resyncId: requestId });
  });

  it('acknowledges a requested device resync only at the advertised baseline cursor', async () => {
    const requestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const service = makeService(query, [{ compacted_through_seq: 51 }], [{ request_id: requestId }]);

    const page = await service.pull('tenant', actor, 51, 500, undefined, 'device-1', requestId);
    expect(page.nextCursor).toBe(51);
    expect(query.mock.calls[1][0]).toContain('delete from sync_resync_requests');
  });

  it('preserves ownership-loss deletes and tombstones in the pulled baseline', async () => {
    const newOwner = '22222222-2222-2222-2222-222222222222';
    const transferredId = '33333333-3333-3333-3333-333333333333';
    const tombstoneId = '44444444-4444-4444-4444-444444444444';
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ wipe_requested_at: null }] })
      .mockResolvedValueOnce({
        rows: [
          { seq: 1, entity: 'leads', row_id: transferredId, owner_before: actor.id, owner_after: newOwner },
          { seq: 2, entity: 'leads', row_id: tombstoneId, owner_before: actor.id, owner_after: actor.id },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { id: transferredId, owner_id: newOwner, field_clocks: {}, deleted_at: null },
          { id: tombstoneId, owner_id: actor.id, field_clocks: {}, deleted_at: new Date() },
        ],
      });
    const service = makeService(query);
    const rep = { ...actor, role: 'sales_exec' as const };

    const page = await service.pull('tenant', rep, 0, 10);

    expect(page.changes).toContainEqual({
      entity: 'leads',
      row: { id: transferredId, _clocks: {} },
      deleted: true,
      reason: 'scope',
    });
    expect(page.changes.find(({ row }) => row.id === tombstoneId))
      .toMatchObject({ deleted: true, reason: 'tombstone' });
  });
});
