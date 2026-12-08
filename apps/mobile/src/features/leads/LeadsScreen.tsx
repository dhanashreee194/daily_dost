import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { can, leadScore, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import { useStages } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';

type LeadRow = SyncRow & {
  name: string; company?: string | null; phone?: string | null; stage: string; temp: string;
  valueMinor: number; note?: string | null;
};

const field = {
  borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3],
  backgroundColor: t.surface, color: t.ink, minHeight: 44,
} as const;

/** M4d · Leads on mobile: search, capture, and the one lead a tap opens. */
export function LeadsScreen({ sync, openLead, openLeadId }: ScreenProps) {
  const sess = useSession();
  const role = sess.user.role;
  const { stages } = useStages();
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const all = sync.rowsOf<LeadRow>('leads');

  const leads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? all.filter((l) => `${l.name} ${l.company ?? ''}`.toLowerCase().includes(s)) : all;
  }, [all, q]);
  const open = all.find((l) => l.id === openLeadId) ?? null;

  const add = async () => {
    if (!name.trim()) return;
    await sync.create('leads', {
      name: name.trim(), stage: stages[0], temp: 'Warm', valueMinor: 0,
      currency: 'INR', tags: [], waOptIn: false, ownerId: sess.user.id,
    });
    setName('');
    setAdding(false);
  };

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1}>Leads</Text>
      <Text style={sub}>{all.length} in your list</Text>

      <TextInput value={q} onChangeText={setQ} placeholder="Search by name or company" accessibilityLabel="Search leads"
        style={{ ...field, marginBottom: t.s[3] }} />

      {can(role, 'lead:create') && (
        <Pressable accessibilityRole="button" onPress={() => setAdding(true)}
          style={{ backgroundColor: t.brand, borderRadius: t.r.md, padding: t.s[3], alignItems: 'center', marginBottom: t.s[3], minHeight: 48, justifyContent: 'center' }}>
          <Text style={{ color: t.onBrand, fontWeight: '700' }}>Add a lead</Text>
        </Pressable>)}

      <FlatList
        data={leads}
        keyExtractor={(l) => l.id}
        renderItem={({ item: l }) => (
          <Pressable style={card} accessibilityRole="button" accessibilityLabel={`Open ${l.name}`} onPress={() => openLead(l.id)}>
            <Text style={{ fontWeight: '700', color: t.ink }}>{l.name}</Text>
            <Text style={{ color: t.muted, fontSize: t.text.sm }}>
              {[l.company, l.stage, l.temp].filter(Boolean).join(' · ')} · score {leadScore(l).score}
            </Text>
          </Pressable>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>
          {q ? 'Nothing matches that search.' : 'No leads yet. They appear here after the first sync.'}
        </Text>} />

      <Modal visible={adding} animationType="slide" transparent onRequestClose={() => setAdding(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: t.scrim }}>
          <View style={{ backgroundColor: t.bg, padding: t.s[4], borderTopLeftRadius: t.r.lg, borderTopRightRadius: t.r.lg }}>
            <Text style={h1}>Add a lead</Text>
            <Text style={sub}>It saves on this phone straight away, synced or not.</Text>
            <TextInput value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="Lead name"
              autoFocus style={{ ...field, marginBottom: t.s[3] }} onSubmitEditing={() => void add()} />
            <View style={{ flexDirection: 'row', gap: t.s[3] }}>
              <Pressable accessibilityRole="button" onPress={() => setAdding(false)} style={{ flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
                <Text style={{ color: t.muted, fontWeight: '700' }}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void add()}
                style={{ flex: 1, backgroundColor: t.brand, borderRadius: t.r.md, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
                <Text style={{ color: t.onBrand, fontWeight: '700' }}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!open} animationType="slide" onRequestClose={() => openLead(null)}>
        {open && <LeadSheet lead={open} stages={stages} canEdit={can(role, 'lead:update')}
          onStage={(stage) => void sync.mutate('leads', open.id, { stage })} onClose={() => openLead(null)} />}
      </Modal>
    </View>
  );
}

function LeadSheet({ lead, stages, canEdit, onStage, onClose }: {
  lead: LeadRow; stages: readonly string[]; canEdit: boolean;
  onStage: (stage: string) => void; onClose: () => void;
}) {
  const score = leadScore(lead);
  return (
    <ScrollView contentContainerStyle={{ padding: t.s[4], backgroundColor: t.bg, flexGrow: 1 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: t.brand, fontWeight: '700' }}>‹ Back</Text>
      </Pressable>
      <Text style={h1}>{lead.name}</Text>
      <Text style={sub}>{[lead.company, lead.phone].filter(Boolean).join(' · ') || 'No company or number yet'}</Text>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: t.ink }}>Lead score {score.score}/100</Text>
        <Text style={{ color: t.muted, fontSize: t.text.sm }}>{score.reasons.join(' · ')}</Text>
      </View>

      <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[2] }}>Stage</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
        {stages.map((s) => {
          const on = s === lead.stage;
          return (
            <Pressable key={s} disabled={!canEdit} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => onStage(s)}
              style={{
                paddingVertical: t.s[3], paddingHorizontal: t.s[4], borderRadius: t.r.pill, minHeight: 44, justifyContent: 'center',
                backgroundColor: on ? t.brand : t.surface, borderWidth: 1, borderColor: on ? t.brand : t.line,
              }}>
              <Text style={{ color: on ? t.onBrand : t.ink }}>{s}</Text>
            </Pressable>);
        })}
      </View>
      {!canEdit && <Text style={{ color: t.muted, fontSize: t.text.xs, marginTop: t.s[2] }}>You can see this lead but not change it.</Text>}

      {lead.note ? <View style={{ ...card, marginTop: t.s[4] }}><Text style={{ color: t.ink }}>{lead.note}</Text></View> : null}
    </ScrollView>
  );
}
