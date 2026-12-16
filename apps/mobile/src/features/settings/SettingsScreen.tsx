import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { DEFAULT_LOCK_PREFS, getLockPrefs, LOCK_DELAYS, setLockPrefs, type LockPrefs } from '../../app/lock';
import { useSession } from '../../app/session-context';
import { useSettings } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, loadThemePreference, setThemePreference, sub, t, type ThemePreference } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

/** C1 · The "You" tab: who you are, what the app is doing, and the way out. */
export function SettingsScreen({ sync, onSignOut }: ScreenProps) {
  const { locale, setLocale, t: tx, tPlural } = useLocale();
  const { name, email, role } = useSession().user;
  const settings = useSettings();
  const [lock, setLock] = useState<LockPrefs>(DEFAULT_LOCK_PREFS);
  const [theme, setTheme] = useState<ThemePreference>('light');
  const [, refreshTheme] = useState(0);
  useEffect(() => { void getLockPrefs().then(setLock); void loadThemePreference().then(setTheme); }, []);
  const saveLock = (p: LockPrefs) => { setLock(p); void setLockPrefs(p); };
  const delayLabel = (s: number) => s === 0 ? tx('mobile.settings.immediately') : s < 3600 ? tx('mobile.settings.minutes', { count: s / 60 }) : tx('mobile.settings.hours', { count: s / 3600 });
  const syncStatus: Record<string, string> = { idle: 'mobile.settings.syncIdle', syncing: 'mobile.settings.syncing', offline: 'mobile.settings.syncOffline', error: 'mobile.settings.syncError', upgrade: 'mobile.settings.syncUpgrade', wiped: 'mobile.settings.syncWiped' };

  return (
    <ScrollView contentContainerStyle={{ padding: t.s[4] }}>
      <Text style={h1()}>{name}</Text>
      <Text style={sub()}>{email} · {tx(`mobile.settings.roles.${role}` as 'mobile.settings.roles.owner' | 'mobile.settings.roles.sales_manager' | 'mobile.settings.roles.sales_exec' | 'mobile.settings.roles.marketing_manager' | 'mobile.settings.roles.viewer')}</Text>

      <View style={card()}>
        <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[2] }}>{tx('mobile.language')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
          {(['en', 'hi', 'mr'] as const).map((choice) => (
            <Pressable key={choice} accessibilityRole="radio" accessibilityState={{ selected: locale === choice }}
              accessibilityLabel={tx(`mobile.languages.${choice}` as 'mobile.languages.en' | 'mobile.languages.hi' | 'mobile.languages.mr')}
              onPress={() => void setLocale(choice)}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: t.s[3], borderRadius: t.r.md, borderWidth: 1,
                borderColor: locale === choice ? t.brandInk : t.line, backgroundColor: locale === choice ? t.brandSoft : t.surface }}>
              <Text style={{ color: t.ink }}>{tx(`mobile.languages.${choice}` as 'mobile.languages.en' | 'mobile.languages.hi' | 'mobile.languages.mr')}</Text>
            </Pressable>))}
        </View>
      </View>

      <View style={card()}>
        <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[2] }}>{tx('mobile.settings.appearance')}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={tx('mobile.settings.appearanceLabel')} style={{ flexDirection: 'row', gap: t.s[2] }}>
          {(['light', 'dark', 'system'] as const).map((choice) => (
            <Pressable key={choice} accessibilityRole="radio" accessibilityState={{ selected: theme === choice }}
              accessibilityLabel={tx(`mobile.settings.${choice}` as 'mobile.settings.light' | 'mobile.settings.dark' | 'mobile.settings.system')}
              accessibilityHint={tx('mobile.settings.themeHint')}
              onPress={() => { setTheme(choice); refreshTheme((v) => v + 1); void setThemePreference(choice); }}
              style={{ width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: t.r.md, borderWidth: 1,
                borderColor: theme === choice ? t.brandInk : t.line, backgroundColor: theme === choice ? t.brandSoft : t.surface }}>
              <AppearanceGlyph theme={choice} color={theme === choice ? t.brandInk : t.muted} />
            </Pressable>))}
        </View>
      </View>

      <View style={card()}>
        <Text style={{ fontWeight: '700', color: t.ink }}>{tx('mobile.settings.sync')}</Text>
        <Text style={{ color: t.muted }}>{tx((syncStatus[sync.status.s] ?? 'mobile.settings.syncError') as 'mobile.settings.syncIdle')}</Text>
        {sync.status.p > 0 && <Text style={{ color: t.warn }}>{tPlural('mobile.settings.syncChanges', sync.status.p)}</Text>}
        {sync.progress && (
          <Text style={{ color: t.muted }}>
            {sync.progress.state === 'wiped'
              ? tx('mobile.settings.syncWiped')
              : `${tx('mobile.shell.initialSync')} ${tx(`mobile.settings.progress.${sync.progress.state}` as 'mobile.settings.progress.started' | 'mobile.settings.progress.page' | 'mobile.settings.progress.complete' | 'mobile.settings.progress.interrupted' | 'mobile.settings.progress.wiped')}: ${sync.progress.rowsProcessed} · ${sync.progress.pagesProcessed} ${tx('mobile.shell.pages')}`}
          </Text>
        )}
        <Pressable accessibilityRole="button" onPress={() => void sync.sync()} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: t.brand, fontWeight: '700' }}>{tx('mobile.settings.syncNow')}</Text>
        </Pressable>
      </View>

      <View style={card()}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
          <Text style={{ fontWeight: '700', color: t.ink }}>{tx('mobile.settings.appLock')}</Text>
          <Switch accessibilityLabel={tx('mobile.settings.appLock')} value={lock.enabled} onValueChange={(enabled) => saveLock({ ...lock, enabled })} />
        </View>
        {lock.enabled && (
          <>
            <Text style={{ color: t.muted }}>{tx('mobile.settings.lockAfter')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
              {LOCK_DELAYS.map((d) => (
                <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: lock.delaySec === d }}
                  onPress={() => saveLock({ ...lock, delaySec: d })}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: t.s[3], borderRadius: t.r.md, borderWidth: 1,
                    borderColor: lock.delaySec === d ? t.brand : t.line }}>
                  <Text style={{ color: lock.delaySec === d ? t.brand : t.muted, fontWeight: lock.delaySec === d ? '700' : '400' }}>{delayLabel(d)}</Text>
                </Pressable>))}
            </View>
          </>)}
      </View>

      <View style={card()}>
        <Text style={{ fontWeight: '700', color: t.ink }}>{tx('mobile.settings.workspace')}</Text>
        <Text style={{ color: t.muted }}>{tx('mobile.settings.stages', { stages: settings.stages.join(' › ') })}</Text>
        <Text style={{ color: t.muted }}>{tx('mobile.settings.currencyRegion', { currency: settings.currency, region: settings.defaultRegion })}</Text>
      </View>

      <Pressable accessibilityRole="button" onPress={onSignOut}
        style={{ ...card(), borderColor: t.danger, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
        <Text style={{ color: t.danger, fontWeight: '700' }}>{tx('auth.signOut')}</Text>
      </Pressable>
      <Text style={{ color: t.muted, fontSize: t.text.xs }}>
        {tx('mobile.settings.signOutWarning')}
      </Text>
    </ScrollView>
  );
}

function AppearanceGlyph({ theme, color }: { theme: ThemePreference; color: string }) {
  if (theme === 'light') return <Text style={{ color, fontSize: 24, lineHeight: 30 }}>☼</Text>;
  if (theme === 'dark') return <Text style={{ color, fontSize: 24, lineHeight: 30 }}>☾</Text>;
  return (
    <View style={{ width: 22, height: 18, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View style={{ width: 22, height: 14, borderWidth: 1.7, borderColor: color, borderRadius: 2 }} />
      <View style={{ width: 8, height: 2, backgroundColor: color }} />
      <View style={{ width: 14, height: 1.7, backgroundColor: color }} />
    </View>);
}
