import Dexie, { type Table } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import type { Mutation, SyncRow } from '@simplecrm/shared';
import { HttpTransport, SyncEngine, type StorageAdapter, type SyncProgress, type SyncStatus } from '@simplecrm/sync';
import { API_BASE, getToken, type Session } from '../app/session';
import { RejectionInbox, type RejectionRecord } from './rejection-inbox';

interface RowRec { entity: string; id: string; row: SyncRow }
export class CrmDb extends Dexie {
  rows!: Table<RowRec, [string, string]>;
  outbox!: Table<Mutation, string>;
  meta!: Table<{ key: string; value: string }, string>;
  rejections!: Table<RejectionRecord, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ rows: '[entity+id], entity', outbox: 'id', meta: 'key' });
    this.version(2).stores({
      rows: '[entity+id], entity',
      outbox: 'id',
      meta: 'key',
      rejections: 'id, status, createdAt',
    });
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
}

let db: CrmDb | null = null;
let adapter: DexieAdapter | null = null;
let rejectionInbox: RejectionInbox | null = null;
let recoveryReady: Promise<void> = Promise.resolve();
export let engine: SyncEngine | null = null;

// ---- sync status as an external store (for the status bar)
export interface SyncViewState {
  status: SyncStatus;
  pending: number;
  progress: SyncProgress | null;
  upgradeMessage: string | null;
  rejectionRecoveryError: string | null;
}

let state: SyncViewState = {
  status: 'idle',
  pending: 0,
  progress: null,
  upgradeMessage: null,
  rejectionRecoveryError: null,
};
const listeners = new Set<() => void>();
const setState = (s: SyncViewState) => { state = s; listeners.forEach((l) => l()); };
export const useSyncState = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);

export function useRejections(): RejectionRecord[] {
  return useLiveQuery(async () => {
    const records = await db?.rejections.toArray();
    return records?.sort((a, b) => b.createdAt - a.createdAt) ?? [];
  }, [db?.name]) ?? [];
}

/** One database per user+tenant so accounts never mix on a shared machine. */
export function startEngine(session: Session) {
  db = new CrmDb(`simplecrm-${session.user.tenantId}-${session.user.id}`);
  adapter = new DexieAdapter(db);
  rejectionInbox = new RejectionInbox(db, db.rejections, db.outbox);
  engine = new SyncEngine(adapter, new HttpTransport(API_BASE, getToken), session.deviceId, {
    onStatus: (status, pending) => setState({
      ...state,
      status,
      pending,
      ...(status === 'syncing' ? { progress: null } : {}),
      ...(status === 'upgrade' ? {} : { upgradeMessage: null }),
    }),
    onProgress: (progress) => setState({ ...state, progress }),
    onUpgradeRequired: (message) => setState({ ...state, upgradeMessage: message }),
    onRejected: (mutation, reason) => rejectionInbox!.record(mutation, reason),
    onWipe: () => wipeLocal(),
  });
  recoveryReady = rejectionInbox.recoverPendingRetries().then(() => {
    setState({ ...state, rejectionRecoveryError: null });
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unable to recover saved rejected changes';
    setState({ ...state, status: 'error', rejectionRecoveryError: message });
    throw error;
  });
  // ask the browser not to evict our data
  void navigator.storage?.persist?.();
  const kick = () => void recoveryReady.then(() => engine?.sync()).catch(() => undefined);
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && kick());
  setInterval(kick, 60_000);
  kick();
}

export async function syncNow(): Promise<void> {
  await recoveryReady;
  await engine?.sync();
}

export async function retryRejected(id: string): Promise<string> {
  await recoveryReady;
  if (!rejectionInbox || !engine) throw new Error('Sync engine is not ready');
  return rejectionInbox.retry(id, (mutation, retryId) => engine!.retryRejected(mutation, retryId));
}

export async function dismissRejected(id: string): Promise<void> {
  await recoveryReady;
  if (!rejectionInbox) throw new Error('Rejection inbox is not ready');
  await rejectionInbox.dismiss(id);
}

export async function wipeLocal() {
  await db?.delete();
  db = null;
  adapter = null;
  rejectionInbox = null;
  engine = null;
  state = {
    status: 'idle',
    pending: 0,
    progress: null,
    upgradeMessage: null,
    rejectionRecoveryError: null,
  };
  listeners.forEach((listener) => listener());
}

/** Live query over a local entity table: UI re-renders when rows change, online or offline. */
export function useRows<T = any>(entity: string): T[] {
  return (useLiveQuery(async () => (await db?.rows.where('entity').equals(entity).toArray())?.map((r) => r.row)
    .filter((r) => !r.deletedAt) ?? [], [entity, db?.name]) ?? []) as T[];
}
