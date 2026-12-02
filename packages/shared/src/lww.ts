import { compareHlc } from './hlc';

/** A synced row as held on a client or sent over the wire (camelCase fields). */
export interface SyncRow {
  id: string;
  /** field name -> HLC of the last accepted write */
  _clocks: Record<string, string>;
  deletedAt?: string | null;
  [field: string]: unknown;
}

/** Apply a patch field-by-field; a field only changes if `hlc` is newer than its clock. */
export function applyPatchLww<T extends SyncRow>(row: T, patch: Record<string, unknown>, hlc: string): T {
  const next: SyncRow = { ...row, _clocks: { ...row._clocks } };
  for (const [field, value] of Object.entries(patch)) {
    if (field === 'id' || field === '_clocks') continue;
    if (compareHlc(hlc, next._clocks[field]) > 0) {
      next[field] = value;
      next._clocks[field] = hlc;
    }
  }
  return next as T;
}

/** Merge two versions of the same row (e.g., local + pulled). Deterministic and commutative. */
export function mergeRows<T extends SyncRow>(a: T, b: T): T {
  const out: SyncRow = { ...a, _clocks: { ...a._clocks } };
  for (const field of Object.keys(b._clocks)) {
    if (compareHlc(b._clocks[field], out._clocks[field]) > 0) {
      out[field] = b[field];
      out._clocks[field] = b._clocks[field];
    }
  }
  for (const [k, v] of Object.entries(b)) if (!(k in out)) out[k] = v;
  return out as T;
}
