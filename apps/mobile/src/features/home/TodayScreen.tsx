import { FlatList, Pressable, Text, View } from 'react-native';
import { createTranslator, leadScore, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import { useStages } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

type Lead = SyncRow & { name: string; company?: string | null; stage: string; temp: string; valueMinor: number };
type Task = SyncRow & { title: string; status: string; dueAt?: string | null };

const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
const greetingKey = () => { const h = new Date().getHours(); return h < 12 ? 'mobile.home.morning' : h < 17 ? 'mobile.home.afternoon' : 'mobile.home.evening'; };
function localizeReason(reason: string, tx: ReturnType<typeof createTranslator>['t'], locale: string) {
  if (reason === 'Deal won') return tx('mobile.home.reasonWon');
  if (reason === 'Deal lost') return tx('mobile.home.reasonLost');
  const stage = reason.match(/^Stage (.+) \(\+(\d+)\)$/);
  if (stage) return tx('mobile.home.reasonStage', { stage: stage[1], score: new Intl.NumberFormat(`${locale}-IN`).format(Number(stage[2])) });
  const temperature = reason.match(/^(.+) lead \(\+(\d+)\)$/);
  if (temperature) return tx('mobile.home.reasonTemp', {
    temperature: tx(`mobile.leads.temperatureValues.${temperature[1]}` as 'mobile.leads.temperatureValues.Hot' | 'mobile.leads.temperatureValues.Warm' | 'mobile.leads.temperatureValues.Cold'),
    score: new Intl.NumberFormat(`${locale}-IN`).format(Number(temperature[2])),
  });
  const overdue = reason.match(/^(\d+) overdue task/);
  if (overdue) return tx('mobile.home.reasonOverdue', { count: Number(overdue[1]) });
  if (reason.startsWith('High deal value')) return tx('mobile.home.reasonHighValue');
  if (reason.startsWith('Medium deal value')) return tx('mobile.home.reasonMediumValue');
  if (reason.startsWith('Customer messaged')) return tx('mobile.home.reasonMessaged');
  if (reason.startsWith('Contacted in last')) return tx('mobile.home.reasonContacted');
  if (reason.startsWith('No contact for')) return tx('mobile.home.reasonNoContact');
  return reason;
}

/** M5 (mobile) · The first screen of the day: what is due, and who is worth calling. */
export function TodayScreen({ sync, openLead }: ScreenProps) {
  const { t: tx, locale } = useLocale();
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
      <Text style={h1()}>{tx(greetingKey())}, {name.split(' ')[0]}</Text>
      <Text style={sub()}>{tx('mobile.home.subtitle')}</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: t.s[2], marginBottom: t.s[3] }}>
        {[[new Intl.NumberFormat(`${locale}-IN`).format(due.length), 'mobile.home.todo'], [new Intl.NumberFormat(`${locale}-IN`).format(open.length), 'mobile.home.activeLeads'], [new Intl.NumberFormat(`${locale}-IN`, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Math.round(potential / 100)), 'mobile.home.potentialSales']].map(([v, k], index) => (
          <View key={String(k)} style={{ ...card(), width: index === 2 ? '100%' : '48%', marginBottom: 0, alignItems: 'flex-start', borderTopWidth: 3, borderTopColor: index === 2 ? t.peach : t.brandSoft }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68} style={{ width: '100%', fontSize: index === 2 ? t.text.xl : t.text.lg, fontWeight: '700', color: t.brandInk, fontVariant: ['tabular-nums'] }}>{v}</Text>
            <Text style={{ fontSize: t.text.xs, color: t.muted, marginTop: t.s[1] }}>{tx(k as 'mobile.home.todo' | 'mobile.home.activeLeads' | 'mobile.home.potentialSales')}</Text>
          </View>))}
      </View>

      <Text style={{ ...h1(), fontSize: t.text.lg }}>{tx('mobile.home.worthCall')}</Text>
      <FlatList
        data={hot}
        keyExtractor={({ l }) => l.id}
        renderItem={({ item: { l, s } }) => (
          <Pressable style={card()} accessibilityRole="button" accessibilityLabel={tx('mobile.home.openLead', { name: l.name })} onPress={() => openLead(l.id)}>
            <Text style={{ fontWeight: '700', color: t.ink }}>{l.name}</Text>
            <Text style={{ color: t.muted, fontSize: t.text.sm }}>{l.stage} · {tx('mobile.home.score', { score: new Intl.NumberFormat(`${locale}-IN`).format(s.score) })} · {s.reasons[0] ? localizeReason(s.reasons[0], tx, locale) : ''}</Text>
          </Pressable>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>
          {leads.length ? tx('mobile.home.nothingOpen', { stages: stages.slice(0, 2).join(' · ') }) : tx('mobile.home.firstSync')}
        </Text>} />
    </View>
  );
}
