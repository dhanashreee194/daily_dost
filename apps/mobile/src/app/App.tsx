import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Appearance, Button, Platform, SafeAreaView, StatusBar as NativeStatusBar, Text, View } from 'react-native';
import { LockScreen, PinSetupScreen } from '../features/auth/LockScreen';
import { LoginScreen } from '../features/auth/LoginScreen';
import { destroyLocalData } from '../sync/engine';
import { clearLock, evaluateLock, markBackground, markUnlocked, needsPinSetup } from './lock';
import { clearSession, offlineExpired, OfflineError, onSessionEnded, readSession, refreshNow, type Sess } from './session';
import { SessionProvider } from './session-context';
import { AuthedApp } from './Shell';
import { loadThemePreference, t, type ThemePreference } from '../ui/theme';
import { LocaleProvider, useLocale } from './locale-context';

/**
 * Session gate. Below it, C1's shell owns the tabs and every screen can assume a session.
 *
 * C2 adds three gates in front of the shell, in this order:
 *  1. offline window — past `offlineSessionDays` without reaching the server, the app does not
 *     open until a refresh succeeds;
 *  2. PIN setup — right after sign-in on a phone with no screen lock;
 *  3. app lock — biometrics / passcode / PIN, state in SecureStore (see lock.ts).
 */
type Gate = 'loading' | 'login' | 'offline_expired' | 'pin_setup' | 'locked' | 'open';

export default function App() {
  return <LocaleProvider><AppContent /></LocaleProvider>;
}

function AppContent() {
  const { t: tx } = useLocale();
  const [sess, setSess] = useState<Sess | null>(null);
  const [gate, setGate] = useState<Gate>('loading');
  const [, setThemePreference] = useState<ThemePreference>('light');
  const sessRef = useRef<Sess | null>(null); sessRef.current = sess;
  const gateRef = useRef<Gate>('loading'); gateRef.current = gate;

  /**
   * Every way out ends here. `destroy` deletes this user's local database: on a sign-out (the You
   * tab promises it), a remote wipe, or too many wrong PINs. A session the server merely refused
   * (say, after a password reset) keeps it, so unsynced work goes up after the next sign-in.
   */
  const signOut = useCallback(async (destroy: boolean) => {
    const u = sessRef.current?.user;
    await clearSession();
    await clearLock();
    setSess(null); setGate('login');
    if (u && destroy) await destroyLocalData(u).catch(() => undefined);
  }, []);

  /** Gate 1, then gate 3. */
  const admit = useCallback(async (s: Sess, coldStart: boolean) => {
    if (offlineExpired(s)) {
      try { await refreshNow(); s = (await readSession()) ?? s; }
      catch (e) {
        if (e instanceof OfflineError) { setSess(s); setGate('offline_expired'); return; }
        return; // session ended: the onSessionEnded listener has already signed out
      }
    }
    setSess(s);
    setGate((await evaluateLock(coldStart)) ? 'locked' : 'open');
  }, []);

  useEffect(() => {
    void loadThemePreference().then(setThemePreference).then(() => readSession()).then((s) => (s ? admit(s, true) : setGate('login')));
    const appearance = Appearance.addChangeListener(() => { void loadThemePreference().then(setThemePreference); });
    const off = onSessionEnded((r) => void signOut(r.wipe));
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') void markBackground();
      // Only re-check a session that is in use: not mid-login and not mid-PIN-setup.
      else if (st === 'active' && sessRef.current && (gateRef.current === 'open' || gateRef.current === 'locked')) void admit(sessRef.current, false);
    });
    return () => { off(); sub.remove(); appearance.remove(); };
  }, [admit, signOut]);

  const body = (() => {
    switch (gate) {
      case 'loading': return <ActivityIndicator style={{ marginTop: 80 }} />;
      case 'login':
        return <LoginScreen onDone={async (s) => {
          setSess(s);
          // Just signed in: the user is who they say. Do not lock them out on the way in.
          await markUnlocked();
          setGate((await needsPinSetup()) ? 'pin_setup' : 'open');
        }} />;
      case 'pin_setup': return <PinSetupScreen onDone={() => setGate('open')} />;
      case 'locked':
        return <LockScreen onUnlocked={() => setGate('open')} onLockedOut={() => void signOut(true)} onSignOut={() => void signOut(true)} />;
      case 'offline_expired':
        return (
          <View style={{ padding: t.s[5], gap: t.s[3], marginTop: 60 }}>
          <Text style={{ fontSize: t.text.xl, fontWeight: '800', color: t.ink }}>{tx('mobile.auth.connectTitle')}</Text>
            <Text style={{ color: t.muted }}>
              {tx('mobile.auth.offlineMessage')}
            </Text>
            <Button title={tx('common.retry')} color={t.brand} onPress={() => sess && void admit(sess, true)} />
          </View>);
      case 'open':
        return sess
          ? <SessionProvider value={sess}><AuthedApp sess={sess} onSignOut={() => void signOut(true)} /></SessionProvider>
          : null;
    }
  })();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === 'android' ? NativeStatusBar.currentHeight ?? 0 : 0 }}>
      <StatusBar style={t.bg === '#1C151B' ? 'light' : 'dark'} />
      {body}
    </SafeAreaView>
  );
}
