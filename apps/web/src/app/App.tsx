import { useEffect, useState } from 'react';
import { HashRouter } from 'react-router-dom';
import { Login } from '../features/auth/Login';
import { pauseEngine, startEngine, wipeLocal } from '../sync/store';
import {
  AUTH_STORAGE_ERROR_EVENT,
  getAuthStorageError,
  initializeAuthStorage,
  loadSession,
  logout,
  SESSION_EVENT,
  WIPE_EVENT,
  type Session,
} from './session';
import { isTauriRuntime } from './tauri-runtime';
import { SessionProvider } from './session-context';
import { SettingsProvider } from './settings-context';
import { Shell } from './Shell';
import { useLocale } from './locale-context';

/**
 * Session gate. Everything below it can assume a session, which is why features call
 * useSession() instead of taking it as a prop.
 */
export function App() {
  const { t } = useLocale();
  const desktop = isTauriRuntime();
  const [initializing, setInitializing] = useState(desktop);
  const [session, setSession] = useState<Session | null>(() => desktop ? null : loadSession());
  const [authStorageError, setAuthStorageError] = useState<string | null>(() => getAuthStorageError());

  useEffect(() => {
    const onStorageError = (event: Event) => {
      setAuthStorageError((event as CustomEvent<string | null>).detail);
    };
    window.addEventListener(AUTH_STORAGE_ERROR_EVENT, onStorageError);
    return () => window.removeEventListener(AUTH_STORAGE_ERROR_EVENT, onStorageError);
  }, []);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void initializeAuthStorage()
      .then(() => {
        if (active) {
          setSession(loadSession());
          setInitializing(false);
        }
      })
      .catch((error: unknown) => {
        console.error('Could not initialize desktop authentication storage', error);
        if (active) setInitializing(false);
      });
    return () => { active = false; };
  }, [desktop]);

  useEffect(() => { if (session) startEngine(session); }, [session]);

  // A9: the sync pull's `wipe` is handled by the engine (store.ts onWipe); this covers the refresh
  // path, which is all a deactivated device has left once its access token has expired.
  useEffect(() => {
    const onWipe = async () => {
      try {
        await logout();
      } catch (error) {
        console.error('Could not clear the refresh token during remote wipe', error);
      }
      await wipeLocal();
      setSession(null);
    };
    window.addEventListener(WIPE_EVENT, onWipe);
    return () => window.removeEventListener(WIPE_EVENT, onWipe);
  }, []);

  // B3: the server ended the session (a 401 on refresh). Back to sign-in, but this person's
  // local database stays: if they sign in again, their unsynced changes go up. Signing in as
  // someone else opens a different database (one per user), so nothing mixes.
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    const onChange = () => {
      if (!loadSession()) { pauseEngine(); setSession((cur) => { if (cur) setEnded(true); return null; }); }
    };
    window.addEventListener(SESSION_EVENT, onChange);
    return () => window.removeEventListener(SESSION_EVENT, onChange);
  }, []);

  if (initializing) return <div role="status">{t('web.login.startingSecureSession')}</div>;

  if (!session) {
    return <>
      {authStorageError && <div className="err" role="alert">{t('web.login.storageError')}</div>}
      <Login notice={ended ? t('web.login.sessionEnded') : undefined}
        onDone={(s) => { setEnded(false); setSession(s); }} />
    </>;
  }
  return (
    <>
      {authStorageError && <div className="err" role="alert">{t('web.login.storageError')}</div>}
      <SessionProvider value={session}>
        <SettingsProvider>
          <HashRouter>
            <Shell onLogout={async () => {
              try {
                await logout();
              } catch (error) {
                console.error('Could not clear the refresh token during sign-out', error);
              }
              await wipeLocal();
              setSession(null);
            }} />
          </HashRouter>
        </SettingsProvider>
      </SessionProvider>
    </>
  );
}
