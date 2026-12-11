import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSession } from '../../app/session-context';
import { useSettings } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';

const STATUS: Record<string, string> = {
  idle: 'Everything is synced', syncing: 'Syncing…',
  offline: 'Offline — your changes are saved on this phone', error: 'The last sync failed; it will retry',
  upgrade: 'Update required before syncing', wiped: 'Local data cleared',
};

/** C1 · The "You" tab: who you are, what the app is doing, and the way out. */
export function SettingsScreen({ sync, onSignOut }: ScreenProps) {
  const { name, email, role } = useSession().user;
  const settings = useSettings();

  return (
    <ScrollView contentContainerStyle={{ padding: t.s[4] }}>
      <Text style={h1}>{name}</Text>
      <Text style={sub}>{email} · {role.replace('_', ' ')}</Text>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: t.ink }}>Sync</Text>
        <Text style={{ color: t.muted }}>{STATUS[sync.status.s] ?? sync.status.s}</Text>
        {sync.status.p > 0 && <Text style={{ color: t.warn }}>{sync.status.p} change{sync.status.p === 1 ? '' : 's'} waiting</Text>}
        {sync.progress && (
          <Text style={{ color: t.muted }}>
            {sync.progress.state === 'wiped'
              ? 'Local data cleared'
              : `Initial sync ${sync.progress.state}: ${sync.progress.rowsProcessed} changes across ${sync.progress.pagesProcessed} pages · cursor ${sync.progress.cursor}${sync.progress.resumed ? ' · resumed' : ''}`}
          </Text>
        )}
        <Pressable accessibilityRole="button" onPress={() => void sync.sync()} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: t.brand, fontWeight: '700' }}>Sync now</Text>
        </Pressable>
      </View>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: t.ink }}>This workspace</Text>
        <Text style={{ color: t.muted }}>Stages: {settings.stages.join(' › ')}</Text>
        <Text style={{ color: t.muted }}>Currency: {settings.currency} · Numbers: {settings.defaultRegion}</Text>
      </View>

      <Pressable accessibilityRole="button" onPress={onSignOut}
        style={{ ...card, borderColor: t.danger, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
        <Text style={{ color: t.danger, fontWeight: '700' }}>Sign out</Text>
      </Pressable>
      <Text style={{ color: t.muted, fontSize: t.text.xs }}>
        Signing out clears this phone's copy of the data. Anything not yet synced is lost, so sync first.
      </Text>
    </ScrollView>
  );
}
