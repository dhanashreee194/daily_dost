import { useState } from 'react';
import { Button, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { can, leadScore, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import type { Sync } from '../../sync/engine';
import { t } from '../../ui/theme';

type LeadRow = SyncRow & { name: string; stage: string; temp: string; valueMinor: number };

/** M4d · Leads on mobile. C4 adds the full offline workflow; this is list + capture. */
export function LeadsScreen({ sync, onSignOut }: { sync: Sync; onSignOut: () => void }) {
  const sess = useSession();
  const role = sess.user.role;
  const [name, setName] = useState('');
  const leads = sync.rowsOf<LeadRow>('leads');

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={{ fontSize: t.text.xl, fontWeight: '800', color: t.ink }}>Leads</Text>
      <Text style={{ color: t.muted, marginBottom: t.s[2] }}>
        {sess.user.name} · {sync.status.s}{sync.status.p ? ` · ${sync.status.p} pending` : ''}
      </Text>
      <View style={{ flexDirection: 'row', gap: t.s[2], marginBottom: t.s[2] }}>
        <Button title="Sync" color={t.brand} onPress={() => void sync.sync()} />
        <Button title="Sign out" color={t.muted} onPress={onSignOut} />
      </View>

      {can(role, 'lead:create') && (
        <View style={{ flexDirection: 'row', gap: t.s[2], marginBottom: t.s[2] }}>
          <TextInput value={name} onChangeText={setName} placeholder="New lead name" accessibilityLabel="New lead name"
            style={{ flex: 1, borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], backgroundColor: t.surface }} />
          <Button title="Add" color={t.brand} onPress={async () => {
            if (!name.trim()) return;
            await sync.create('leads', {
              name: name.trim(), stage: 'New', temp: 'Warm', valueMinor: 0,
              currency: 'INR', tags: [], waOptIn: false, ownerId: sess.user.id,
            });
            setName('');
          }} />
        </View>)}

      <FlatList
        data={leads}
        keyExtractor={(l) => l.id}
        renderItem={({ item: l }) => (
          <Pressable style={{ backgroundColor: t.surface, padding: t.s[4], borderRadius: t.r.lg, marginBottom: t.s[2], borderWidth: 1, borderColor: t.line }}>
            <Text style={{ fontWeight: '700', color: t.ink }}>{l.name}</Text>
            <Text style={{ color: t.muted }}>{l.stage} · {l.temp} · score {leadScore(l).score}</Text>
          </Pressable>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>No leads yet. They appear here after the first sync.</Text>} />
    </View>
  );
}
