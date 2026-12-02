import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Button, FlatList, Pressable, SafeAreaView, Text, TextInput, View } from 'react-native';
import { can, leadScore, type Role, type SyncRow } from '@simplecrm/shared';
import { HttpTransport, SyncEngine, type SyncStatus } from '@simplecrm/sync';
import { SqliteAdapter } from './src/sqlite-adapter';

// Android emulator reaches the host at 10.0.2.2
const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
interface Sess { accessToken: string; refreshToken: string; user: { id: string; name: string; role: Role; tenantId: string } }

async function api(path: string, body: unknown) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status === 401 ? 'Invalid credentials' : 'Request failed');
  return r.json();
}

export default function App() {
  const [sess, setSess] = useState<Sess | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { SecureStore.getItemAsync('session').then((s) => { if (s) setSess(JSON.parse(s)); setReady(true); }); }, []);
  if (!ready) return <ActivityIndicator style={{ marginTop: 80 }} />;
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#f7f8f6' }}><StatusBar style="dark" />
    {sess ? <Home sess={sess} setSess={setSess} /> : <Login onDone={async (s) => { await SecureStore.setItemAsync('session', JSON.stringify(s)); setSess(s); }} />}
  </SafeAreaView>;
}

function Login({ onDone }: { onDone: (s: Sess) => void }) {
  const [f, setF] = useState({ tenant: 'demo', email: '', password: '' });
  const [err, setErr] = useState('');
  return (
    <View style={{ padding: 24, gap: 10, marginTop: 60 }}>
      <Text style={{ fontSize: 26, fontWeight: '800' }}>SimpleCRM</Text>
      {(['tenant', 'email', 'password'] as const).map((k) => (
        <TextInput key={k} placeholder={k} autoCapitalize="none" secureTextEntry={k === 'password'} value={f[k]}
          onChangeText={(v) => setF({ ...f, [k]: v })} style={{ borderWidth: 1, borderColor: '#e6e8e4', borderRadius: 10, padding: 12, backgroundColor: '#fff' }} />))}
      {!!err && <Text style={{ color: '#c94b4b' }}>{err}</Text>}
      <Button title="Sign in" color="#2f6f5e" onPress={async () => {
        try { const r = await api('/v1/auth/login', f); onDone({ accessToken: r.accessToken, refreshToken: r.refreshToken, user: r.user }); } catch (e) { setErr((e as Error).message); }
      }} />
    </View>
  );
}

function Home({ sess, setSess }: { sess: Sess; setSess: (s: Sess | null) => void }) {
  const engine = useRef<SyncEngine | null>(null);
  const store = useRef<SqliteAdapter | null>(null);
  const [leads, setLeads] = useState<SyncRow[]>([]);
  const [status, setStatus] = useState<{ s: SyncStatus; p: number }>({ s: 'idle', p: 0 });
  const [name, setName] = useState('');
  const sessRef = useRef(sess); sessRef.current = sess;

  const reload = useCallback(async () => setLeads((await store.current!.listRows('leads')).filter((l) => !l.deletedAt)), []);

  useEffect(() => {
    (async () => {
      store.current = await SqliteAdapter.open(`crm-${sess.user.tenantId}-${sess.user.id}`);
      // NOTE: production needs refresh-token rotation like apps/web/src/api.ts (getToken)
      const transport = new HttpTransport(BASE, async () => sessRef.current.accessToken);
      engine.current = new SyncEngine(store.current, transport, `mobile-${sess.user.id}`, {
        onStatus: (s, p) => setStatus({ s, p }), onChange: () => void reload(),
      });
      await reload();
      void engine.current.sync().catch(() => undefined);
    })();
  }, [sess.user.id, reload]);

  const role = sess.user.role;
  return (
    <View style={{ flex: 1, padding: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: '800' }}>Leads</Text>
      <Text style={{ color: '#6b7280', marginBottom: 8 }}>
        {sess.user.name} · {status.s}{status.p ? ` · ${status.p} pending` : ''}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
        <Button title="Sync" color="#2f6f5e" onPress={() => engine.current?.sync().catch(() => undefined)} />
        <Button title="Sign out" color="#888" onPress={async () => { await SecureStore.deleteItemAsync('session'); setSess(null); }} />
      </View>
      {can(role, 'lead:create') && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
          <TextInput value={name} onChangeText={setName} placeholder="New lead name" style={{ flex: 1, borderWidth: 1, borderColor: '#e6e8e4', borderRadius: 10, padding: 10, backgroundColor: '#fff' }} />
          <Button title="Add" color="#2f6f5e" onPress={async () => {
            if (!name.trim()) return;
            await engine.current!.create('leads', { name: name.trim(), stage: 'New', temp: 'Warm', valueMinor: 0, currency: 'INR', tags: [], waOptIn: false, ownerId: sess.user.id });
            setName('');
          }} />
        </View>)}
      <FlatList data={leads} keyExtractor={(l) => l.id}
        renderItem={({ item }) => {
          const l = item as SyncRow & { name: string; stage: string; temp: string; valueMinor: number };
          return (
            <Pressable style={{ backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e6e8e4' }}>
              <Text style={{ fontWeight: '700' }}>{l.name}</Text>
              <Text style={{ color: '#6b7280' }}>{l.stage} · {l.temp} · score {leadScore(l).score}</Text>
            </Pressable>);
        }}
        ListEmptyComponent={<Text style={{ color: '#6b7280' }}>No leads yet. They appear here after the first sync.</Text>} />
    </View>
  );
}
