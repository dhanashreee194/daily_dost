/**
 * B25 · Desktop app lock.
 *
 * Setting a PIN creates a random 256-bit store key and wraps it with a key derived from the PIN
 * (PBKDF2-SHA-256, 310 000 rounds, AES-GCM). Only the wrapped key, the salt and a failure count are
 * kept, in the OS keychain through the desktop shell; the PIN itself is never stored. Unlocking
 * unwraps the store key into memory, and locking forgets it again. A wrong PIN fails the AES-GCM
 * check, so there is no PIN hash to attack offline without paying the PBKDF2 cost per guess.
 */
export const PIN_RE = /^\d{4,8}$/;
export const PBKDF2_ROUNDS = 310_000;
/** Wrong PINs allowed before each attempt has to wait; the wait doubles after that. */
export const FREE_ATTEMPTS = 5;
export const BASE_WAIT_MS = 30_000;
export const MAX_WAIT_MS = 15 * 60_000;
export const IDLE_LOCK_MS = 5 * 60_000;

export interface LockRecord { v: 1; salt: string; iv: string; wrapped: string; rounds: number; failures: number; lastFailAt: number | null }

/** Where the record lives: the OS keychain on desktop, memory in tests. */
export interface LockStorage {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const subtle = () => globalThis.crypto.subtle;
/** TS 5.7 types byte arrays by their backing buffer; WebCrypto wants a plain ArrayBuffer-backed one. */
const bs = (u: Uint8Array) => u as unknown as BufferSource;

async function pinKey(pin: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', bs(new TextEncoder().encode(pin)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bs(salt), iterations: rounds }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** How long the next attempt must wait, given the failures so far. */
export function waitFor(rec: Pick<LockRecord, 'failures' | 'lastFailAt'>, now = Date.now()): number {
  if (rec.failures < FREE_ATTEMPTS || rec.lastFailAt === null) return 0;
  const wait = Math.min(MAX_WAIT_MS, BASE_WAIT_MS * 2 ** (rec.failures - FREE_ATTEMPTS));
  return Math.max(0, rec.lastFailAt + wait - now);
}

export type UnlockResult = { ok: true } | { ok: false; reason: 'wrong_pin' | 'wait' | 'no_pin'; waitMs?: number };

export class AppLock {
  private key: CryptoKey | null = null;
  private listeners = new Set<() => void>();
  constructor(private store: LockStorage, private rounds = PBKDF2_ROUNDS) {}

  private emit() { for (const l of this.listeners) l(); }
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }

  private async read(): Promise<LockRecord | null> {
    const raw = await this.store.get();
    return raw ? (JSON.parse(raw) as LockRecord) : null;
  }

  async hasPin() { return (await this.read()) !== null; }
  get unlocked() { return this.key !== null; }
  /** The store key, only while unlocked. Local data encryption builds on this. */
  get storeKey() { return this.key; }

  /** Sets or replaces the PIN. The app stays unlocked with a fresh store key. */
  async setPin(pin: string) {
    if (!PIN_RE.test(pin)) throw new Error('PIN must be 4 to 8 digits.');
    const raw = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const wrapped = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: bs(iv) }, await pinKey(pin, salt, this.rounds), bs(raw)));
    const rec: LockRecord = { v: 1, salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped), rounds: this.rounds, failures: 0, lastFailAt: null };
    await this.store.set(JSON.stringify(rec));
    this.key = await subtle().importKey('raw', bs(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
    raw.fill(0);
    this.emit();
  }

  async unlock(pin: string, now = Date.now()): Promise<UnlockResult> {
    const rec = await this.read();
    if (!rec) return { ok: false, reason: 'no_pin' };
    const wait = waitFor(rec, now);
    if (wait > 0) return { ok: false, reason: 'wait', waitMs: wait };
    let raw: Uint8Array;
    try {
      raw = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: bs(unb64(rec.iv)) },
        await pinKey(pin, unb64(rec.salt), rec.rounds), bs(unb64(rec.wrapped))));
    } catch {
      const next = { ...rec, failures: rec.failures + 1, lastFailAt: now };
      await this.store.set(JSON.stringify(next));
      const w = waitFor(next, now);
      return w > 0 ? { ok: false, reason: 'wait', waitMs: w } : { ok: false, reason: 'wrong_pin' };
    }
    if (rec.failures) await this.store.set(JSON.stringify({ ...rec, failures: 0, lastFailAt: null }));
    this.key = await subtle().importKey('raw', bs(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
    raw.fill(0);
    this.emit();
    return { ok: true };
  }

  lock() { if (this.key) { this.key = null; this.emit(); } }

  /** Removes the PIN. Used when it is turned off and on sign-out. */
  async clear() { await this.store.remove(); this.key = null; this.emit(); }
}

export function memoryLockStorage(): LockStorage {
  let v: string | null = null;
  return { get: async () => v, set: async (x) => { v = x; }, remove: async () => { v = null; } };
}

async function invoke<T>(command: string, args?: Record<string, string>): Promise<T> {
  const { invoke: call } = await import('@tauri-apps/api/core');
  return call<T>(command, args);
}

export const keychainLockStorage: LockStorage = {
  get: () => invoke<string | null>('get_app_lock_record'),
  set: (record) => invoke<void>('set_app_lock_record', { record }),
  remove: () => invoke<void>('delete_app_lock_record'),
};
