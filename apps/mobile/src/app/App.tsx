import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView } from 'react-native';
import { LoginScreen } from '../features/auth/LoginScreen';
import { LeadsScreen } from '../features/leads/LeadsScreen';
import { useSyncEngine } from '../sync/engine';
import { clearSession, readSession, writeSession, type Sess } from './session';
import { SessionProvider } from './session-context';
import { t } from '../ui/theme';

/** Session gate. Navigation (C1) slots in below this once more than one screen exists. */
export default function App() {
  const [sess, setSess] = useState<Sess | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { void readSession().then((s) => { setSess(s); setReady(true); }); }, []);

  if (!ready) return <ActivityIndicator style={{ marginTop: 80 }} />;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style="dark" />
      {sess
        ? <SessionProvider value={sess}><Home sess={sess} onSignOut={async () => { await clearSession(); setSess(null); }} /></SessionProvider>
        : <LoginScreen onDone={async (s) => { await writeSession(s); setSess(s); }} />}
    </SafeAreaView>
  );
}

function Home({ sess, onSignOut }: { sess: Sess; onSignOut: () => void }) {
  const sync = useSyncEngine(sess);
  return <LeadsScreen sync={sync} onSignOut={onSignOut} />;
}
