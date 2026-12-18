import { describe, expect, it } from 'vitest';
import { AppLock, BASE_WAIT_MS, FREE_ATTEMPTS, MAX_WAIT_MS, memoryLockStorage, waitFor } from './app-lock';

// Real PBKDF2 rounds are slow on purpose; the tests check the logic with a cheap setting.
const make = () => { const store = memoryLockStorage(); return { store, lock: new AppLock(store, 1_000) }; };

describe('B25 · desktop app lock', () => {
  it('starts with no PIN and nothing to unlock', async () => {
    const { lock } = make();
    expect(await lock.hasPin()).toBe(false);
    expect(await lock.unlock('1234')).toEqual({ ok: false, reason: 'no_pin' });
  });

  it('only accepts 4 to 8 digits', async () => {
    const { lock } = make();
    for (const bad of ['123', '123456789', '12a4', '']) await expect(lock.setPin(bad)).rejects.toThrow(/4 to 8 digits/);
    await expect(lock.setPin('12345678')).resolves.toBeUndefined();
  });

  it('keeps no PIN and no usable key in storage', async () => {
    const { store, lock } = make();
    await lock.setPin('482913');
    const raw = (await store.get())!;
    expect(raw).not.toContain('482913');
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['failures', 'iv', 'lastFailAt', 'rounds', 'salt', 'v', 'wrapped']);
  });

  it('holds the store key only while unlocked', async () => {
    const { lock } = make();
    await lock.setPin('4829');
    expect(lock.unlocked).toBe(true);
    lock.lock();
    expect(lock.unlocked).toBe(false);
    expect(lock.storeKey).toBeNull();
    expect(await lock.unlock('0000')).toEqual({ ok: false, reason: 'wrong_pin' });
    expect(lock.storeKey).toBeNull();
    expect(await lock.unlock('4829')).toEqual({ ok: true });
    expect(lock.storeKey).not.toBeNull();
  });

  it('unwraps the same store key every time, and a new PIN makes a new one', async () => {
    const { lock } = make();
    await lock.setPin('4829');
    const data = new TextEncoder().encode('lead 42');
    const iv = new Uint8Array(12);
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock.storeKey!, data);
    lock.lock();
    await lock.unlock('4829');
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, lock.storeKey!, sealed);
    expect(new TextDecoder().decode(opened)).toBe('lead 42');
    await lock.setPin('9999');
    await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, lock.storeKey!, sealed)).rejects.toThrow();
  });

  it('makes wrong guesses wait after five, doubling each time, and remembers across restarts', async () => {
    const { store, lock } = make();
    await lock.setPin('4829');
    lock.lock();
    const t0 = 1_000_000;
    for (let i = 1; i < FREE_ATTEMPTS; i++) expect((await lock.unlock('0000', t0)).ok).toBe(false);
    const fifth = await lock.unlock('0000', t0);
    expect(fifth).toEqual({ ok: false, reason: 'wait', waitMs: BASE_WAIT_MS });
    // Even the right PIN waits, and a fresh AppLock on the same storage (an app restart) still waits.
    const restarted = new AppLock(store, 1_000);
    expect(await restarted.unlock('4829', t0 + 1_000)).toMatchObject({ ok: false, reason: 'wait' });
    expect(await restarted.unlock('4829', t0 + BASE_WAIT_MS)).toEqual({ ok: true });
    expect(JSON.parse((await store.get())!).failures).toBe(0);
  });

  it('caps the wait at 15 minutes', () => {
    expect(waitFor({ failures: FREE_ATTEMPTS + 1, lastFailAt: 0 }, 0)).toBe(BASE_WAIT_MS * 2);
    expect(waitFor({ failures: 40, lastFailAt: 0 }, 0)).toBe(MAX_WAIT_MS);
  });

  it('forgets everything when cleared (turning the PIN off, or signing out)', async () => {
    const { store, lock } = make();
    await lock.setPin('4829');
    await lock.clear();
    expect(await store.get()).toBeNull();
    expect(lock.unlocked).toBe(false);
    expect(await lock.hasPin()).toBe(false);
  });
});
