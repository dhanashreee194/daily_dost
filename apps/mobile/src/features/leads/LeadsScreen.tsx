import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { FlatList, Linking, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { can, leadScore, LOST_REASONS, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import { useStages } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';
import { LeadForm } from './LeadForm';
import { useLocale } from '../../app/locale-context';

type LeadRow = SyncRow & {
  name: string; company?: string | null; phone?: string | null; email?: string | null; interest?: string | null;
  source?: string | null; stage: string; temp: string; valueMinor: number; currency?: string; note?: string | null;
  nextAction?: string | null; tags?: string[]; waOptIn?: boolean; ownerId?: string;
};

/** C9 · Every list row is the same height, so FlatList can place row 40 000 without measuring 39 999. */
const ROW_H = 76;
const ROW_GAP = t.s[2];

type Indexed = { lead: LeadRow; hay: string; score: number };

const LeadItem = memo(function LeadItem({ item, onOpen }: { item: Indexed; onOpen: (id: string) => void }) {
  const { t: tx, locale } = useLocale();
  const l = item.lead;
  return (
    <Pressable style={{ ...card(), height: ROW_H, marginBottom: ROW_GAP, justifyContent: 'center' }} accessibilityRole="button"
      accessibilityLabel={tx('mobile.leads.openLead', { name: l.name })} onPress={() => onOpen(l.id)}>
      <Text numberOfLines={1} style={{ fontWeight: '700', color: t.ink }}>{l.name}</Text>
      <Text numberOfLines={1} style={{ color: t.muted, fontSize: t.text.sm }}>
        {[l.company, l.stage, l.temp].filter(Boolean).join(' · ')} · {tx('mobile.home.score', { score: new Intl.NumberFormat(`${locale}-IN`).format(item.score) })}
      </Text>
    </Pressable>
  );
});

const field = () => ({
  borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3],
  backgroundColor: t.surface, color: t.ink, minHeight: 44,
});

/** M4d · Leads on mobile: search, capture, and the one lead a tap opens. */
export function LeadsScreen({ sync, openLead, openLeadId }: ScreenProps) {
  const { t: tx, tPlural, locale } = useLocale();
  const sess = useSession();
  const role = sess.user.role;
  const { stages, lostStage } = useStages();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const all = sync.rowsOf<LeadRow>('leads');

  // C9 · Search text and score are worked out once per sync, not once per keystroke or per frame.
  const indexed = useMemo<Indexed[]>(() => all.map((l) => ({
    lead: l,
    hay: `${l.name} ${l.company ?? ''} ${l.phone ?? ''} ${l.email ?? ''} ${(l.tags ?? []).join(' ')}`.toLowerCase(),
    score: leadScore(l).score,
  })), [all]);
  // Typing stays responsive: the filter over 50 k rows runs at lower priority than the keystroke.
  const query = useDeferredValue(q.trim().toLowerCase());
  const leads = useMemo(() => (query ? indexed.filter((x) => x.hay.includes(query)) : indexed), [indexed, query]);
  const onOpen = useCallback((id: string) => openLead(id), [openLead]);
  const open = all.find((l) => l.id === openLeadId) ?? null;

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1()}>{tx('mobile.tabs.leads')}</Text>
      <Text style={sub()}>{tPlural('mobile.leads.inList', all.length, { count: new Intl.NumberFormat(`${locale}-IN`).format(all.length) })}</Text>

      <TextInput value={q} onChangeText={setQ} placeholder={tx('mobile.leads.search')} accessibilityLabel={tx('mobile.leads.searchLabel')}
        style={{ ...field(), marginBottom: t.s[3] }} />

      {can(role, 'lead:create') && (
        <Pressable accessibilityRole="button" onPress={() => setAdding(true)}
          style={{ backgroundColor: t.brand, borderRadius: t.r.md, padding: t.s[3], alignItems: 'center', marginBottom: t.s[3], minHeight: 48, justifyContent: 'center' }}>
          <Text style={{ color: t.onBrand, fontWeight: '700' }}>{tx('mobile.leads.add')}</Text>
        </Pressable>)}

      <FlatList
        data={leads}
        keyExtractor={(x) => x.lead.id}
        renderItem={({ item }) => <LeadItem item={item} onOpen={onOpen} />}
        getItemLayout={(_, index) => ({ length: ROW_H + ROW_GAP, offset: (ROW_H + ROW_GAP) * index, index })}
        initialNumToRender={15}
        maxToRenderPerBatch={20}
        windowSize={9}
        removeClippedSubviews
        ListEmptyComponent={<Text style={{ color: t.muted }}>
          {q ? tx('mobile.leads.noSearch') : tx('mobile.leads.empty')}
        </Text>} />

      <Modal visible={adding} animationType="slide" onRequestClose={() => setAdding(false)}>
        <LeadForm ownerId={sess.user.id} onCancel={() => setAdding(false)}
          onSave={async (patch) => { await sync.create('leads', patch); setAdding(false); }} />
      </Modal>

      <Modal visible={!!open} animationType="slide" onRequestClose={() => (editing ? setEditing(false) : openLead(null))}>
        {open && (editing
          ? <LeadForm lead={open} ownerId={open.ownerId ?? sess.user.id} onCancel={() => setEditing(false)}
              onSave={async (patch) => { await sync.mutate('leads', open.id, patch); setEditing(false); }} />
          : <LeadSheet lead={open} stages={stages} lostStage={lostStage} canEdit={can(role, 'lead:update')} onEdit={() => setEditing(true)}
              onStage={(stage, lostReason) => void sync.mutate('leads', open.id, lostReason ? { stage, lostReason } : { stage })}
              onClose={() => openLead(null)} />)}
      </Modal>
    </View>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return value ? (
    <View style={{ flexDirection: 'row', paddingVertical: t.s[1] }}>
      <Text style={{ color: t.muted, width: 110 }}>{label}</Text><Text style={{ color: t.ink, flex: 1 }}>{value}</Text>
    </View>) : null;
}

function LeadSheet({ lead, stages, lostStage, canEdit, onStage, onEdit, onClose }: {
  lead: LeadRow; stages: readonly string[]; lostStage: string; canEdit: boolean;
  onStage: (stage: string, lostReason?: string) => void; onEdit: () => void; onClose: () => void;
}) {
  const { t: tx, locale } = useLocale();
  const digits = (lead.phone ?? '').replace(/\D/g, '');
  const action = (label: string, onPress: () => void, primary = false) => (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={{ flex: 1, minHeight: 48, borderRadius: t.r.md, alignItems: 'center', justifyContent: 'center',
        backgroundColor: primary ? t.brand : t.surface, borderWidth: 1, borderColor: primary ? t.brand : t.line }}>
      <Text style={{ color: primary ? t.onBrand : t.ink, fontWeight: '700' }}>{label}</Text>
    </Pressable>);
  const score = leadScore(lead);
  // B9: the lost stage asks why first, as on the web; the server refuses it without a reason.
  const [askWhy, setAskWhy] = useState(false);
  return (
    <ScrollView contentContainerStyle={{ padding: t.s[4], backgroundColor: t.bg, flexGrow: 1 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={tx('mobile.leads.close')} onPress={onClose} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: t.brand, fontWeight: '700' }}>{tx('mobile.leads.back')}</Text>
      </Pressable>
      <Text style={h1()}>{lead.name}</Text>
      <Text style={sub()}>{[lead.company, lead.interest].filter(Boolean).join(' · ') || tx('mobile.leads.noCompany')}</Text>

      <View style={{ flexDirection: 'row', gap: t.s[2], marginBottom: t.s[3] }}>
        {lead.phone ? action(tx('mobile.leads.call'), () => void Linking.openURL(`tel:${lead.phone}`), true) : null}
        {digits ? action(tx('mobile.leads.whatsapp'), () => void Linking.openURL(`https://wa.me/${digits}`)) : null}
        {canEdit ? action(tx('mobile.leads.edit'), onEdit) : null}
      </View>

      <View style={card()}>
        <Row label={tx('mobile.leads.phone')} value={lead.phone} />
        <Row label={tx('mobile.leads.email')} value={lead.email} />
        <Row label={tx('mobile.leads.source')} value={lead.source} />
        <Row label={tx('mobile.leads.temperature')} value={tx(`mobile.leads.temperatureValues.${lead.temp}` as 'mobile.leads.temperatureValues.Hot' | 'mobile.leads.temperatureValues.Warm' | 'mobile.leads.temperatureValues.Cold')} />
        <Row label={tx('mobile.leads.value')} value={lead.valueMinor ? new Intl.NumberFormat(`${locale}-IN`, { style: 'currency', currency: lead.currency ?? 'INR' }).format(lead.valueMinor / 100) : null} />
        <Row label={tx('mobile.leads.nextAction')} value={lead.nextAction} />
        <Row label={tx('mobile.leads.tags')} value={(lead.tags ?? []).length ? (lead.tags ?? []).map((x) => `#${x}`).join(' ') : null} />
        <Row label={tx('mobile.leads.whatsapp')} value={lead.waOptIn ? tx('mobile.leads.agreed') : null} />
      </View>

      <View style={card()}>
        <Text style={{ fontWeight: '700', color: t.ink }}>{tx('mobile.leads.leadScore', { score: new Intl.NumberFormat(`${locale}-IN`).format(score.score) })}</Text>
        <Text style={{ color: t.muted, fontSize: t.text.sm }}>{score.reasons.join(' · ')}</Text>
      </View>

      <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[2] }}>{tx('mobile.leads.stage')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
        {stages.map((s) => {
          const on = s === lead.stage;
          return (
            <Pressable key={s} disabled={!canEdit} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => (s === lostStage && lead.stage !== lostStage ? setAskWhy(true) : onStage(s))}
              style={{
                paddingVertical: t.s[3], paddingHorizontal: t.s[4], borderRadius: t.r.pill, minHeight: 44, justifyContent: 'center',
                backgroundColor: on ? t.brand : t.surface, borderWidth: 1, borderColor: on ? t.brand : t.line,
              }}>
              <Text style={{ color: on ? t.onBrand : t.ink }}>{s}</Text>
            </Pressable>);
        })}
      </View>
      {askWhy && (
        <View style={{ ...card(), marginTop: t.s[3] }} accessibilityRole="radiogroup" accessibilityLabel={tx('mobile.leads.lostGroupLabel')}>
          <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[2] }}>{tx('mobile.leads.lostWhy')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
            {LOST_REASONS.map((r) => {
              const reasonKey = ({ 'Price too high': 'price', 'Went with a competitor': 'competitor', 'No budget': 'budget', 'Not the right time': 'timing', 'Stopped responding': 'response', 'Not a real lead': 'notLead' } as const)[r];
              return (
              <Pressable key={r} accessibilityRole="button" onPress={() => { setAskWhy(false); onStage(lostStage, r); }}
                style={{ paddingVertical: t.s[2], paddingHorizontal: t.s[3], borderRadius: t.r.pill, minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
                <Text style={{ color: t.ink }}>{tx(`mobile.leads.lostReasons.${reasonKey}` as 'mobile.leads.lostReasons.price' | 'mobile.leads.lostReasons.competitor' | 'mobile.leads.lostReasons.budget' | 'mobile.leads.lostReasons.timing' | 'mobile.leads.lostReasons.response' | 'mobile.leads.lostReasons.notLead')}</Text>
              </Pressable>);
            })}
          </View>
          <Pressable accessibilityRole="button" onPress={() => setAskWhy(false)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: t.muted }}>{tx('mobile.leads.keepOpen')}</Text>
          </Pressable>
        </View>)}
      {!canEdit && <Text style={{ color: t.muted, fontSize: t.text.xs, marginTop: t.s[2] }}>{tx('mobile.leads.readOnly')}</Text>}

      {lead.note ? <View style={{ ...card(), marginTop: t.s[4] }}><Text style={{ color: t.ink }}>{lead.note}</Text></View> : null}
    </ScrollView>
  );
}
