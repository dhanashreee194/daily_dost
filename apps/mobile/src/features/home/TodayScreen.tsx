import { FlatList, Pressable, Text, View } from 'react-native';
import { leadScore, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import { useStages } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';

type Lead = SyncRow & { name: string; company?: string | null; stage: string; temp: string; valueMinor: number };
type Task = SyncRow & { title: string; status: string; dueAt?: string | null };

const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const money = (minor: number, currency: string) =>
  `${currency === 'INR' ? '₹' : currency + ' '}${Math.round(minor / 100).toLocaleString('en-IN')}`;

/** M5 (mobile) · The first screen of the day: what is due, and who is worth calling. */
export function TodayScreen({ sync, openLead }: ScreenProps) {
  const { name } = useSession().user;
  const { stages, open: openStageNames } = useStages();
  const leads = sync.rowsOf<Lead>('leads');
  const tasks = sync.rowsOf<Task>('tasks');

  const open = leads.filter((l) => openStageNames.includes(l.stage));
  const due = tasks.filter((x) => x.status === 'open' && x.dueAt && new Date(x.dueAt).getTime() <= endOfToday());
  const hot = open.map((l) => ({ l, s: leadScore(l) })).sort((a, b) => b.s.score - a.s.score).slice(0, 5);
  const potential = open.reduce((n, l) => n + (l.valueMinor || 0), 0);

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1()}>{greeting()}, {name.split(' ')[0]}</Text>
      <Text style={sub()}>The few things worth doing today.</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: t.s[2], marginBottom: t.s[3] }}>
        {[[due.length, 'To do today'], [open.length, 'Active leads'], [money(potential, 'INR'), 'Potential sales']].map(([v, k], index) => (
          <View key={String(k)} style={{ ...card(), width: index === 2 ? '100%' : '48%', marginBottom: 0, alignItems: 'flex-start', borderTopWidth: 3, borderTopColor: index === 2 ? t.peach : t.brandSoft }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68} style={{ width: '100%', fontSize: index === 2 ? t.text.xl : t.text.lg, fontWeight: '700', color: t.brandInk, fontVariant: ['tabular-nums'] }}>{v}</Text>
            <Text style={{ fontSize: t.text.xs, color: t.muted, marginTop: t.s[1] }}>{k}</Text>
          </View>))}
      </View>

      <Text style={{ ...h1(), fontSize: t.text.lg }}>Worth a call</Text>
      <FlatList
        data={hot}
        keyExtractor={({ l }) => l.id}
        renderItem={({ item: { l, s } }) => (
          <Pressable style={card()} accessibilityRole="button" accessibilityLabel={`Open ${l.name}`} onPress={() => openLead(l.id)}>
            <Text style={{ fontWeight: '700', color: t.ink }}>{l.name}</Text>
            <Text style={{ color: t.muted, fontSize: t.text.sm }}>{l.stage} · score {s.score} · {s.reasons[0] ?? ''}</Text>
          </Pressable>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>
          {leads.length ? `Nothing open in ${stages.slice(0, 2).join(' or ')} yet.` : 'Leads appear here after the first sync.'}
        </Text>} />
    </View>
  );
}
