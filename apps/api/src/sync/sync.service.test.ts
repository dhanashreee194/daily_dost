import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SYNC_PROTOCOL, uuidv7, type Mutation } from '@simplecrm/shared';
import { pullQuerySchema } from './sync.controller';
import { SyncService } from './sync.service';
import { serverClock } from './row-store';

const actor = { id: '11111111-1111-1111-1111-111111111111', role: 'owner' as const, teamIds: [] };

function makeService(query: ReturnType<typeof vi.fn>) {
  const db = {
    tx: vi.fn(async (_tenantId: string, fn: (c: { query: typeof query }) => Promise<unknown>) =>
      fn({ query })),
  };
  return new SyncService(db as never, {} as never, { error: vi.fn() } as never);
}

describe('A20 · sync pull pagination', () => {
  it('accepts documented cursor and limit defaults', () => {
    expect(pullQuerySchema.parse({}).cursor).toBe(0);
    expect(pullQuerySchema.parse({}).limit).toBe(500);
  });

  describe('request ID propagation', () => {
    it('persists the HTTP request ID with the message outbox event', async () => {
      const requestId = 'req-client-1234';
      const leadId = uuidv7();
      const messageId = uuidv7();
      const query = vi.fn(async (sql: string) => {
        if (sql.startsWith('insert into applied_mutations')) return { rowCount: 1, rows: [] };
        if (sql.startsWith('select * from messages')) return { rowCount: 0, rows: [] };
        if (sql.startsWith('select owner_id from leads')) return { rowCount: 1, rows: [{ owner_id: actor.id }] };
        return { rowCount: 1, rows: [] };
      });
      const db = {
        tx: vi.fn(async (_tenantId: string, fn: (c: { query: typeof query }) => Promise<unknown>) => fn({ query })),
      };
      const service = new SyncService(
        db as never,
        {} as never,
        { error: vi.fn() } as never,
      );
      const mutation: Mutation = {
        id: 'mutation-safe-id',
        entity: 'messages',
        rowId: messageId,
        op: 'upsert',
        patch: { leadId, body: 'test message' },
        hlc: serverClock.next(),
      };

      await service.push('tenant', actor, {
        protocol: SYNC_PROTOCOL,
        deviceId: 'device',
        mutations: [mutation],
      }, requestId);

      expect(query).toHaveBeenCalledWith(
        expect.stringContaining('insert into whatsapp_job_outbox'),
        ['tenant', messageId, requestId],
      );
    });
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
    expect(query.mock.calls[1][1]).toEqual([10, 3]);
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
    expect(query.mock.calls[1][1]).toEqual([30, 3]);
    expect(page.nextCursor).toBe(32);
    expect(page.nextCursor).not.toBe(33);
    expect(page.hasMore).toBe(true);
  });
});
