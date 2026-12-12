import Dexie, { type Table } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import type { Mutation, SyncRow } from '@simplecrm/shared';
import { HttpTransport, SyncEngine, type StorageAdapter, type SyncProgress, type SyncStatus } from '@simplecrm/sync';
import { API_BASE, getToken, type Session } from '../app/session';

interface RowRec { entity: string; id: string; row: SyncRow }
export class CrmDb extends Dexie {
  rows!: Table<RowRec, [string, string]>;
  outbox!: Table<Mutation, string>;
  meta!: Table<{ key: string; value: string }, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ rows: '[entity+id], entity', outbox: 'id', meta: 'key' });
  }
}

/** IndexedDB implementation of the sync StorageAdapter (web + desktop). Mobile uses SQLite. */
export class DexieAdapter implements StorageAdapter {
  constructor(readonly db: CrmDb) {}
  async getRow(e: string, id: string) { return (await this.db.rows.get([e, id]))?.row; }
  async putRow(e: string, row: SyncRow) { await this.db.rows.put({ entity: e, id: row.id, row }); }
  async putRows(e: string, rows: SyncRow[]) {
    await this.db.rows.bulkPut(rows.map((row) => ({ entity: e, id: row.id, row })));
  }
  async applyPageChanges(
    upserts: { entity: string; row: SyncRow }[],
    deletions: { entity: string; id: string }[],
  ) {
    await this.db.transaction('rw', this.db.rows, async () => {
      if (deletions.length) {
        await this.db.rows.bulkDelete(deletions.map(({ entity, id }) => [entity, id]));
      }
      if (upserts.length) {
        await this.db.rows.bulkPut(upserts.map(({ entity, row }) => ({ entity, id: row.id, row })));
      }
    });
  }
  async clearLocalData() {
    await this.db.transaction('rw', this.db.rows, this.db.outbox, this.db.meta, async () => {
      await this.db.rows.clear();
      await this.db.outbox.clear();
      await this.db.meta.clear();
    });
  }
  async deleteRow(e: string, id: string) { await this.db.rows.delete([e, id]); }
  async listRows(e: string) { return (await this.db.rows.where('entity').equals(e).toArray()).map((r) => r.row); }
  async outboxAdd(m: Mutation) { await this.db.outbox.put(m); }
  async outboxAll() { return this.db.outbox.orderBy('id').toArray(); } // uuidv7 => time ordered
  async outboxRemove(ids: string[]) { await this.db.outbox.bulkDelete(ids); }
  async metaGet(key: string) { return (await this.db.meta.get(key))?.value; }
  async metaSet(key: string, value: string) { await this.db.meta.put({ key, value }); }
  async resetForResync(cursor: number, resyncId: string): Promise<void> {
    await this.db.transaction('rw', this.db.rows, this.db.meta, async () => {
      await this.db.rows.clear();
      await this.db.meta.bulkPut([
        { key: 'cursor', value: String(cursor) },
        { key: 'initialSyncInProgress', value: 'true' },
        { key: 'initialSyncCompleted', value: 'false' },
        { key: 'resyncAck', value: resyncId },
      ]);
    });
  }
}

let db: CrmDb | null = null;
let adapter: DexieAdapter | null = null;
export let engine: SyncEngine | null = null;

// ---- sync status as an external store (for the status bar)
let state: { status: SyncStatus; pending: number; progress: SyncProgress | null } = {
  status: 'idle',
  pending: 0,
  progress: null,
};
const listeners = new Set<() => void>();
const setState = (s: typeof state) => { state = s; listeners.forEach((l) => l()); };
export const useSyncState = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
export const rejections: string[] = [];

/** One database per user+tenant so accounts never mix on a shared machine. */
export function startEngine(session: Session) {
  db = new CrmDb(`simplecrm-${session.user.tenantId}-${session.user.id}`);
  adapter = new DexieAdapter(db);
  engine = new SyncEngine(adapter, new HttpTransport(API_BASE, getToken), session.deviceId, {
    onStatus: (status, pending) => setState({ ...state, status, pending, progress: status === 'syncing' ? null : state.progress }),
    onProgress: (progress) => setState({ ...state, progress }),
    onRejected: (m, reason) => rejections.push(`${m.entity} change was rejected (${reason})`),
  });
  // ask the browser not to evict our data
  void navigator.storage?.persist?.();
  const kick = () => void engine?.sync().catch(() => undefined);
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && kick());
  setInterval(kick, 60_000);
  kick();
}

export async function wipeLocal() { await db?.delete(); db = null; adapter = null; engine = null; }

/** Live query over a local entity table: UI re-renders when rows change, online or offline. */
export function useRows<T = any>(entity: string): T[] {
  return (useLiveQuery(async () => (await db?.rows.where('entity').equals(entity).toArray())?.map((r) => r.row)
    .filter((r) => !r.deletedAt) ?? [], [entity, db?.name]) ?? []) as T[];
}
