import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { can } from '@simplecrm/shared';
import { useSyncEngine } from '../sync/engine';
import { t } from '../ui/theme';
import { SettingsProvider } from './settings-context';
import { TABS } from './routes';
import { useSession } from './session-context';
import type { Sess } from './session';

/**
 * C1 · The mobile shell: the tab bar, the offline banner, and the one place a screen is chosen.
 *
 * Deliberately hand-rolled rather than react-navigation. The app has four tabs, no stacks and
 * no URL scheme yet; a tab bar is ~40 lines, and the one thing navigation libraries buy us —
 * deep links — is not wired on mobile until C9. Cross-screen state travels the same way it does
 * on the web: as a value held here (openLeadId), never as an import between feature folders.
 */
export function Shell({ sess, onSignOut }: { sess: Sess; onSignOut: () => void }) {
  const sync = useSyncEngine(sess);
  const role = useSession().user.role;
  const tabs = useMemo(() => TABS.filter((tab) => can(role, tab.perm)), [role]);
  const primaryKeys = ['today', 'leads', 'tasks'];
  const primaryTabs = primaryKeys.map((key) => tabs.find((tab) => tab.key === key)).filter((tab): tab is (typeof tabs)[number] => !!tab);
  const moreTabs = tabs.filter((tab) => !primaryKeys.includes(tab.key));
  const [active, setActive] = useState(tabs[0]?.key ?? 'leads');
  const [openLeadId, setOpenLead] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const current = tabs.find((tab) => tab.key === active) ?? tabs[0];
  const openLeadFromScreen = useCallback((id: string | null) => {
    if (id) setActive('leads');
    setOpenLead(id);
  }, []);
  if (!current) return <Text style={{ padding: t.s[5], color: t.muted }}>This account has no screens it may open.</Text>;

  const offline = sync.status.s === 'offline' || sync.status.s === 'error';
  const initialSyncProgress = sync.progress?.phase === 'initial'
    && (sync.progress.state === 'started' || sync.progress.state === 'page')
    ? sync.progress
    : null;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {offline && (
        <View accessibilityRole="alert" style={{ backgroundColor: t.warnSoft, paddingVertical: t.s[2], paddingHorizontal: t.s[4] }}>
          <Text style={{ color: t.warn, fontSize: t.text.sm }}>
            Working offline{sync.status.p ? ` · ${sync.status.p} change${sync.status.p === 1 ? '' : 's'} waiting to sync` : ' · everything is saved on this phone'}
          </Text>
        </View>)}
      {initialSyncProgress && (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Initial sync: ${initialSyncProgress.rowsProcessed} records across ${initialSyncProgress.pagesProcessed} pages`}
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', alignItems: 'center', gap: t.s[2], paddingVertical: t.s[2], paddingHorizontal: t.s[4] }}
        >
          <ActivityIndicator size="small" color={t.brand} />
          <Text style={{ color: t.muted, fontSize: t.text.sm }}>
            Initial sync · {initialSyncProgress.rowsProcessed.toLocaleString()} records · {initialSyncProgress.pagesProcessed} pages
            {initialSyncProgress.hasMore ? ' · loading more' : ' · finishing'}
          </Text>
        </View>
      )}

      <View style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: t.s[4], borderBottomWidth: 1, borderBottomColor: t.line }}>
        <Text accessibilityRole="header" style={{ color: t.brandInk, fontFamily: 'Georgia', fontSize: 21, fontWeight: '600' }}>SimpleCRM</Text>
      </View>

      <View style={{ flex: 1 }}>
        <current.Screen sync={sync} onSignOut={onSignOut} openLead={openLeadFromScreen} openLeadId={openLeadId} />
      </View>

      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface, paddingHorizontal: t.s[2], paddingTop: t.s[1], paddingBottom: Platform.OS === 'ios' ? t.s[2] : t.s[1] }}>
        {primaryTabs.map((tab) => {
          const on = tab.key === current.key;
          return (
            <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.label}
              onPress={() => { setActive(tab.key); setOpenLead(null); setMoreOpen(false); }}
              style={{ flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', borderRadius: t.r.md, minHeight: 44,
                backgroundColor: on ? t.brandSoft : 'transparent', marginHorizontal: 2 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: t.text.xs, color: on ? t.brandInk : t.muted, fontWeight: on ? '700' : '500' }}>{tab.label}</Text>
            </Pressable>);
        })}
        {moreTabs.length > 0 && <Pressable accessibilityRole="button" accessibilityState={{ selected: moreTabs.some((tab) => tab.key === current.key), expanded: moreOpen }}
          accessibilityLabel="More sections" onPress={() => setMoreOpen(true)}
          style={{ flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: t.r.md,
            backgroundColor: moreTabs.some((tab) => tab.key === current.key) ? t.brandSoft : 'transparent', marginHorizontal: 2 }}>
          <Text style={{ color: moreTabs.some((tab) => tab.key === current.key) ? t.brandInk : t.muted, fontWeight: '600', fontSize: t.text.xs }}>More</Text>
        </Pressable>}
      </View>

      <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)} statusBarTranslucent>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close sections menu" onPress={() => setMoreOpen(false)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.scrim }} />
          <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: t.s[4], paddingBottom: t.s[5], borderWidth: 1, borderColor: t.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: t.s[2] }}>
              <Text accessibilityRole="header" style={{ color: t.ink, fontFamily: 'Georgia', fontSize: t.text.xl }}>More</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setMoreOpen(false)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: t.muted, fontSize: 24 }}>×</Text>
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {moreTabs.map((tab) => {
                const selected = tab.key === current.key;
                return <Pressable key={tab.key} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => {
                  setActive(tab.key); setOpenLead(null); setMoreOpen(false);
                }} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: t.s[3], borderRadius: t.r.md,
                  backgroundColor: selected ? t.brandSoft : 'transparent' }}>
                  <Text style={{ color: selected ? t.brandInk : t.ink, fontSize: t.text.md, fontWeight: selected ? '700' : '500' }}>{tab.label}</Text>
                </Pressable>;
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function AuthedApp({ sess, onSignOut }: { sess: Sess; onSignOut: () => void }) {
  return (
    <SettingsProvider sess={sess}>
      <Shell sess={sess} onSignOut={onSignOut} />
    </SettingsProvider>
  );
}
