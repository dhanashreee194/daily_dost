import { createContext, useContext, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { AppLock, IDLE_LOCK_MS, keychainLockStorage, PIN_RE } from './app-lock';
import { isTauriRuntime } from './tauri-runtime';

/** One lock for the whole desktop app; null in a browser, where there is no keychain. */
export const appLock: AppLock | null = isTauriRuntime() ? new AppLock(keychainLockStorage) : null;

type State = { supported: boolean; hasPin: boolean; refresh: () => Promise<void> };
const LockCtx = createContext<State>({ supported: false, hasPin: false, refresh: async () => undefined });
export const useAppLock = () => useContext(LockCtx);

const fmtWait = (ms: number) => (ms >= 60_000 ? `${Math.ceil(ms / 60_000)} min` : `${Math.ceil(ms / 1000)} s`);

/**
 * B25 · Renders nothing of the app while it is locked: the children are not mounted, so no lead,
 * note or message is on screen or in the React tree until the PIN is entered.
 */
export function AppLockGate({ lock = appLock, children, onForgot }: { lock?: AppLock | null; children: ReactNode; onForgot: () => void }) {
  const [hasPin, setHasPin] = useState<boolean | null>(lock ? null : false);
  const [supported, setSupported] = useState(!!lock);
  const unlocked = useSyncExternalStore((l) => lock?.subscribe(l) ?? (() => undefined), () => lock?.unlocked ?? true);

  const refresh = async () => {
    if (!lock) return;
    try { setHasPin(await lock.hasPin()); } catch { setSupported(false); setHasPin(false); }
  };
  useEffect(() => { void refresh(); }, [lock]);

  // Lock after five idle minutes, and whenever the PIN is set and the app is not unlocked.
  useEffect(() => {
    if (!lock || !hasPin || !unlocked) return;
    let timer = window.setTimeout(() => lock.lock(), IDLE_LOCK_MS);
    const poke = () => { window.clearTimeout(timer); timer = window.setTimeout(() => lock.lock(), IDLE_LOCK_MS); };
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove'] as const;
    events.forEach((e) => window.addEventListener(e, poke, { passive: true }));
    return () => { window.clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, poke)); };
  }, [lock, hasPin, unlocked]);

  if (hasPin === null) return null;
  const locked = !!lock && hasPin && !unlocked;
  return (
    <LockCtx.Provider value={{ supported, hasPin: !!hasPin, refresh }}>
      {locked ? <LockScreen lock={lock!} onForgot={onForgot} /> : children}
    </LockCtx.Provider>
  );
}

function LockScreen({ lock, onForgot }: { lock: AppLock; onForgot: () => void }) {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await lock.unlock(pin);
    setBusy(false);
    setPin('');
    if (!r.ok) setMsg(r.reason === 'wait' ? `Too many wrong PINs. Try again in ${fmtWait(r.waitMs ?? 0)}.` : 'Wrong PIN.');
  };
  return (
    <main className="login" aria-label="App locked">
      <form className="card" onSubmit={submit} style={{ maxWidth: 320, margin: '15vh auto' }}>
        <h1>SimpleCRM is locked</h1>
        <label htmlFor="app-pin">Enter your PIN</label>
        <input id="app-pin" type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={8}
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        {msg && <div className="err" role="alert">{msg}</div>}
        <button className="btn primary" disabled={busy || pin.length < 4} style={{ width: '100%', marginTop: 8 }}>
          {busy ? 'Checking…' : 'Unlock'}
        </button>
        <button type="button" className="btn" style={{ width: '100%', marginTop: 8 }} onClick={onForgot}>
          Forgot PIN? Sign out
        </button>
      </form>
    </main>
  );
}

/** Sidebar controls: set, change or turn off the PIN, and lock now. Desktop only. */
export function AppLockControls({ lock = appLock }: { lock?: AppLock | null }) {
  const { supported, hasPin, refresh } = useAppLock();
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState<string | null>(null);
  if (!lock || !supported) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!PIN_RE.test(pin)) return setErr('Use 4 to 8 digits.');
    if (pin !== again) return setErr('The two PINs do not match.');
    await lock.setPin(pin);
    setEditing(false); setPin(''); setAgain(''); setErr(null);
    await refresh();
  };

  if (editing) {
    return (
      <form onSubmit={save} aria-label="Set app PIN">
        <input type="password" inputMode="numeric" placeholder="New PIN" aria-label="New PIN" maxLength={8} value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        <input type="password" inputMode="numeric" placeholder="Repeat PIN" aria-label="Repeat PIN" maxLength={8} value={again}
          onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} />
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn primary" style={{ width: '100%' }}>Save PIN</button>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={() => setEditing(false)}>Cancel</button>
      </form>
    );
  }
  return (
    <div className="app-lock">
      {hasPin ? <>
        <button className="btn" style={{ width: '100%' }} onClick={() => lock.lock()}>Lock now</button>
        <button className="btn" style={{ width: '100%' }} onClick={() => setEditing(true)}>Change PIN</button>
        <button className="btn" style={{ width: '100%' }} onClick={async () => { await lock.clear(); await refresh(); }}>Turn off PIN</button>
      </> : <button className="btn" style={{ width: '100%' }} onClick={() => setEditing(true)}>Set app PIN</button>}
    </div>
  );
}
