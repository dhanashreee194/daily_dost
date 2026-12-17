import { useEffect, useState } from 'react';
import { Button, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { checkPin, deviceCanAuthenticate, hasPin, MAX_PIN_FAILURES, setPin, unlockWithDevice } from '../../app/lock';
import { t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

const input = () => ({ borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], backgroundColor: t.surface, color: t.ink, minHeight: 48, fontSize: t.text.lg, letterSpacing: 6 });
const PIN_OK = /^\d{4,8}$/;

/** C2 · Shown whenever the app is locked. Asks the phone first, then the app PIN if there is one. */
export function LockScreen({ onUnlocked, onLockedOut, onSignOut }: { onUnlocked: () => void; onLockedOut: () => void; onSignOut: () => void }) {
  const { t: tx } = useLocale();
  const [device, setDevice] = useState(false);
  const [pinSet, setPinSet] = useState(false);
  const [pin, setPinText] = useState('');
  const [err, setErr] = useState('');

  const tryDevice = async () => { if (await unlockWithDevice()) onUnlocked(); };
  useEffect(() => {
    void (async () => {
      const [d, p] = await Promise.all([deviceCanAuthenticate(), hasPin()]);
      setDevice(d); setPinSet(p);
      if (d) await tryDevice();
    })();
  }, []);

  return (
    <View style={{ padding: t.s[5], gap: t.s[3] }}>
      <Text style={{ fontSize: t.text.xxl, fontWeight: '800', color: t.ink }}>{tx('mobile.auth.appLocked')}</Text>
      {device && <Button title={tx('mobile.auth.unlock')} color={t.brand} onPress={() => void tryDevice()} />}
      {pinSet && (
        <>
          <TextInput accessibilityLabel={tx('mobile.auth.appPin')} placeholder={tx('mobile.auth.appPin')} keyboardType="number-pad" secureTextEntry maxLength={8}
            value={pin} onChangeText={setPinText} style={input()} />
          <Button title={tx('mobile.auth.unlockPin')} color={t.brand} disabled={!PIN_OK.test(pin)} onPress={async () => {
            const r = await checkPin(pin);
            setPinText('');
            if (r === 'ok') onUnlocked();
            else if (r === 'locked_out') { setErr(tx('mobile.auth.lockedOut')); onLockedOut(); }
            else setErr(tx('mobile.auth.wrongPin', { count: MAX_PIN_FAILURES }));
          }} />
        </>)}
      {!device && !pinSet && <Text style={{ color: t.muted }}>{tx('mobile.auth.cannotUnlock')}</Text>}
      {!!err && <Text style={{ color: t.danger }}>{err}</Text>}
      <Pressable accessibilityRole="button" onPress={onSignOut} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ color: t.danger, fontWeight: '700' }}>{tx('auth.signOut')}</Text>
      </Pressable>
    </View>
  );
}

/** C2 · Right after sign-in on a phone with no biometrics or passcode: choose an app PIN. */
export function PinSetupScreen({ onDone }: { onDone: () => void }) {
  const { t: tx } = useLocale();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [err, setErr] = useState('');
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={8}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: t.s[5], gap: t.s[3] }}>
        <Text style={{ fontSize: t.text.xl, fontWeight: '700', fontFamily: 'Georgia', color: t.ink }}>{tx('mobile.auth.choosePin')}</Text>
        <Text style={{ color: t.muted }}>{tx('mobile.auth.pinDescription')}</Text>
        <TextInput accessibilityLabel={tx('mobile.auth.newPin')} placeholder={tx('mobile.auth.newPin')} placeholderTextColor={t.muted} keyboardType="number-pad" secureTextEntry maxLength={8} value={a} onChangeText={setA} style={input()} />
        <TextInput accessibilityLabel={tx('mobile.auth.repeatPin')} placeholder={tx('mobile.auth.repeatPin')} placeholderTextColor={t.muted} keyboardType="number-pad" secureTextEntry maxLength={8} value={b} onChangeText={setB} style={input()} />
        {!!err && <Text accessibilityRole="alert" style={{ color: t.danger }}>{err}</Text>}
        <Button title={tx('mobile.auth.savePin')} color={t.brand} disabled={!PIN_OK.test(a)} onPress={async () => {
          if (a !== b) { setErr(tx('mobile.auth.pinMismatch')); return; }
          await setPin(a);
          onDone();
        }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
