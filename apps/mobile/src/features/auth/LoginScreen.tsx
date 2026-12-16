import { useState } from 'react';
import { Button, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { login, type Sess } from '../../app/session';
import { t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

/** M1 (mobile) · Sign-in. */
export function LoginScreen({ onDone }: { onDone: (s: Sess) => void }) {
  const { t: tx } = useLocale();
  const [f, setF] = useState({ tenant: 'demo', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={8}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: t.s[5], gap: t.s[3] }}>
        <Text style={{ fontSize: t.text.xxl, fontWeight: '600', fontFamily: 'Georgia', color: t.brandInk, marginBottom: t.s[2] }}>SimpleCRM</Text>
        {(['tenant', 'email', 'password'] as const).map((k) => (
          <TextInput key={k} placeholder={tx(`mobile.auth.${k}` as 'mobile.auth.tenant' | 'mobile.auth.email' | 'mobile.auth.password')} placeholderTextColor={t.muted} accessibilityLabel={tx(`mobile.auth.${k}` as 'mobile.auth.tenant' | 'mobile.auth.email' | 'mobile.auth.password')}
            autoCapitalize="none" secureTextEntry={k === 'password'} value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })}
            style={{ borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], minHeight: 48, fontSize: 16, color: t.ink, backgroundColor: t.surface }} />))}
        {!!err && <Text accessibilityRole="alert" style={{ color: t.danger }}>{err}</Text>}
        <Button title={busy ? tx('mobile.auth.signingIn') : tx('auth.signIn')} color={t.brand} disabled={busy} onPress={async () => {
          setErr(''); setBusy(true);
          try { onDone(await login(f.tenant, f.email, f.password)); }
          catch (e) {
            const message = (e as Error).message;
            setErr(message === 'Invalid credentials' ? tx('mobile.auth.sessionInvalid') : tx('mobile.auth.requestFailed'));
          } finally { setBusy(false); }
        }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
