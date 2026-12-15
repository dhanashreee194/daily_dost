import { useState } from 'react';
import { Button, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { login, type Sess } from '../../app/session';
import { t } from '../../ui/theme';

/** M1 (mobile) · Sign-in. */
export function LoginScreen({ onDone }: { onDone: (s: Sess) => void }) {
  const [f, setF] = useState({ tenant: 'demo', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={8}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: t.s[5], gap: t.s[3] }}>
        <Text style={{ fontSize: t.text.xxl, fontWeight: '600', fontFamily: 'Georgia', color: t.brandInk, marginBottom: t.s[2] }}>SimpleCRM</Text>
        {(['tenant', 'email', 'password'] as const).map((k) => (
          <TextInput key={k} placeholder={k[0].toUpperCase() + k.slice(1)} placeholderTextColor={t.muted} accessibilityLabel={k}
            autoCapitalize="none" secureTextEntry={k === 'password'} value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })}
            style={{ borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], minHeight: 48, fontSize: 16, color: t.ink, backgroundColor: t.surface }} />))}
        {!!err && <Text accessibilityRole="alert" style={{ color: t.danger }}>{err}</Text>}
        <Button title={busy ? 'Signing in…' : 'Sign in'} color={t.brand} disabled={busy} onPress={async () => {
          setErr(''); setBusy(true);
          try { onDone(await login(f.tenant, f.email, f.password)); }
          catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
