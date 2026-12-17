import { FlatList, Pressable, Text, View } from 'react-native';
import { can, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

type Task = SyncRow & { title: string; status: string; priority: string; dueAt?: string | null; leadId?: string | null };

const when = (iso: string | null | undefined, tx: ReturnType<typeof import('@simplecrm/shared').createTranslator>['t'], locale: string) => {
  if (!iso) return tx('mobile.tasks.noDate');
  const d = new Date(iso); const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same ? tx('mobile.tasks.today', { time: new Intl.DateTimeFormat(`${locale}-IN`, { hour: 'numeric', minute: '2-digit' }).format(d) }) : new Intl.DateTimeFormat(`${locale}-IN`).format(d);
};

/** M5 (mobile) · Follow-ups. Ticking one off works offline; the outbox carries it when the phone is back. */
export function TasksScreen({ sync, openLead }: ScreenProps) {
  const { t: tx, tPlural, locale } = useLocale();
  const role = useSession().user.role;
  const editable = can(role, 'task:update');
  const tasks = sync.rowsOf<Task>('tasks')
    .slice()
    .sort((a, b) => (a.status === b.status ? (a.dueAt ?? '').localeCompare(b.dueAt ?? '') : a.status === 'open' ? -1 : 1));

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1()}>{tx('mobile.tasks.title')}</Text>
      <Text style={sub()}>{tPlural('mobile.tasks.openCount', tasks.filter((x) => x.status === 'open').length, { count: new Intl.NumberFormat(`${locale}-IN`).format(tasks.filter((x) => x.status === 'open').length) })}</Text>
      <FlatList
        data={tasks}
        keyExtractor={(x) => x.id}
        renderItem={({ item: x }) => (
          <View style={card()}>
            <Text style={{ fontWeight: '700', color: t.ink, textDecorationLine: x.status === 'done' ? 'line-through' : 'none' }}>{x.title}</Text>
            <Text style={{ color: x.status === 'open' ? t.muted : t.ok, fontSize: t.text.sm }}>{when(x.dueAt, tx, locale)} · {tx(`mobile.tasks.priority${x.priority[0].toUpperCase()}${x.priority.slice(1)}` as 'mobile.tasks.priorityLow' | 'mobile.tasks.priorityNormal' | 'mobile.tasks.priorityHigh')}</Text>
            <View style={{ flexDirection: 'row', gap: t.s[3], marginTop: t.s[2] }}>
              {editable && (
                <Pressable accessibilityRole="button" accessibilityLabel={tx(x.status === 'open' ? 'mobile.tasks.markDone' : 'mobile.tasks.reopen', { title: x.title })}
                  onPress={() => void sync.mutate('tasks', x.id, { status: x.status === 'open' ? 'done' : 'open' })}
                  style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: t.brand, fontWeight: '700' }}>{tx(x.status === 'open' ? 'mobile.tasks.markDoneButton' : 'mobile.tasks.reopen', { title: x.title })}</Text>
                </Pressable>)}
              {x.leadId && (
                <Pressable accessibilityRole="button" onPress={() => openLead(x.leadId!)} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: t.muted }}>{tx('mobile.tasks.openLead')}</Text>
                </Pressable>)}
            </View>
          </View>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>{tx('mobile.tasks.empty')}</Text>} />
    </View>
  );
}
