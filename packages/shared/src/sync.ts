import type { SyncRow } from './lww';

export const SYNC_PROTOCOL = 1;

export interface Mutation {
  /** unique per mutation => idempotent push */
  id: string;
  entity: string;
  rowId: string;
  op: 'upsert' | 'delete';
  patch?: Record<string, unknown>;
  hlc: string;
}

export interface PushRequest {
  protocol: number;
  deviceId: string;
  mutations: Mutation[];
}

export type MutationStatus = 'applied' | 'duplicate' | 'rejected';
export interface MutationResult {
  id: string;
  status: MutationStatus;
  reason?: 'forbidden' | 'invalid' | 'clock' | 'unknown_entity' | 'scope';
}
export interface PushResponse {
  results: MutationResult[];
  serverTime: string;
}

export interface PulledChange {
  entity: string;
  row: SyncRow;
  /** true = remove from local store (tombstone or lost visibility) */
  deleted: boolean;
  reason?: 'tombstone' | 'scope';
}
export interface PullResponse {
  changes: PulledChange[];
  nextCursor: number;
  hasMore: boolean;
  wipe?: boolean;
}
