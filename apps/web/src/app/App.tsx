import { useEffect, useState } from 'react';
import { HashRouter } from 'react-router-dom';
import { Login } from '../features/auth/Login';
import { startEngine, wipeLocal } from '../sync/store';
import { loadSession, logout, type Session } from './session';
import { SessionProvider } from './session-context';
import { SettingsProvider } from './settings-context';
import { Shell } from './Shell';

/**
 * Session gate. Everything below it can assume a session, which is why features call
 * useSession() instead of taking it as a prop.
 */
export function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  useEffect(() => { if (session) startEngine(session); }, [session]);

  if (!session) return <Login onDone={setSession} />;
  return (
    <SessionProvider value={session}>
      <SettingsProvider>
        <HashRouter>
          <Shell onLogout={async () => { logout(); await wipeLocal(); setSession(null); }} />
        </HashRouter>
      </SettingsProvider>
    </SessionProvider>
  );
}
