import { FlatList, Pressable, Text, View } from 'react-native';
import { can, type SyncRow } from '@simplecrm/shared';
import { useSession } from '../../app/session-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';

type Task = SyncRow & { title: string; status: string; priority: string; dueAt?: string | null; leadId?: string | null };

const when = (iso?: string | null) => {
  if (!iso) return 'no date';
  const d = new Date(iso); const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same ? `today ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : d.toLocaleDateString('en-IN');
};

/** M5 (mobile) · Follow-ups. Ticking one off works offline; the outbox carries it when the phone is back. */
export function TasksScreen({ sync, openLead }: ScreenProps) {
  const role = useSession().user.role;
  const editable = can(role, 'task:update');
  const tasks = sync.rowsOf<Task>('tasks')
    .slice()
    .sort((a, b) => (a.status === b.status ? (a.dueAt ?? '').localeCompare(b.dueAt ?? '') : a.status === 'open' ? -1 : 1));

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1()}>Tasks</Text>
      <Text style={sub()}>{tasks.filter((x) => x.status === 'open').length} open</Text>
      <FlatList
        data={tasks}
        keyExtractor={(x) => x.id}
        renderItem={({ item: x }) => (
          <View style={card()}>
            <Text style={{ fontWeight: '700', color: t.ink, textDecorationLine: x.status === 'done' ? 'line-through' : 'none' }}>{x.title}</Text>
            <Text style={{ color: x.status === 'open' ? t.muted : t.ok, fontSize: t.text.sm }}>{when(x.dueAt)} · {x.priority}</Text>
            <View style={{ flexDirection: 'row', gap: t.s[3], marginTop: t.s[2] }}>
              {editable && (
                <Pressable accessibilityRole="button" accessibilityLabel={x.status === 'open' ? `Mark ${x.title} done` : `Reopen ${x.title}`}
                  onPress={() => void sync.mutate('tasks', x.id, { status: x.status === 'open' ? 'done' : 'open' })}
                  style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: t.brand, fontWeight: '700' }}>{x.status === 'open' ? 'Mark done' : 'Reopen'}</Text>
                </Pressable>)}
              {x.leadId && (
                <Pressable accessibilityRole="button" onPress={() => openLead(x.leadId!)} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: t.muted }}>Open lead</Text>
                </Pressable>)}
            </View>
          </View>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>Nothing to do. Tasks created on any device show up here.</Text>} />
    </View>
  );
}
