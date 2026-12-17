import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import type { SyncRow } from '@simplecrm/shared';
import { useStages } from '../../app/settings-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

type Lead = SyncRow & { name: string; company?: string | null; stage: string; temp?: string; valueMinor?: number; currency?: string; updatedAt?: string };
const money = (minor = 0, currency = 'INR') => `${currency === 'INR' ? '₹' : `${currency} `}${Math.round(minor / 100).toLocaleString('en-IN')}`;

/** Native pipeline view; opening a row hands its lead ID to the shared lead detail flow. */
export function PipelineScreen({ sync, openLead }: ScreenProps) {
  const { t: tx, tPlural, locale } = useLocale();
  const { stages } = useStages();
  const [selected, setSelected] = useState(stages[0] ?? '');
  const leads = sync.rowsOf<Lead>('leads');
  const counts = useMemo(() => stages.map((stage) => ({ stage, count: leads.filter((lead) => lead.stage === stage).length })), [stages, leads]);
  useEffect(() => { if (!stages.includes(selected)) setSelected(stages[0] ?? ''); }, [stages, selected]);
  const visible = leads.filter((lead) => lead.stage === selected).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

  return (
    <View style={{ flex: 1, padding: t.s[4] }}>
      <Text style={h1()}>{tx('pipeline.title')}</Text>
      <Text style={sub()}>{tPlural('pipeline.leadCount', leads.length)} · {tPlural('mobile.pipeline.stageCount', stages.length)}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.s[2], paddingBottom: t.s[3], alignItems: 'flex-start' }}
        accessibilityRole="tablist" accessibilityLabel={tx('mobile.pipeline.stagesLabel')}>
        {counts.map(({ stage, count }) => {
          const active = stage === selected;
          return (
          <Pressable key={stage} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={`${stage} · ${count}`} onPress={() => setSelected(stage)}
              style={{ width: 152, height: 52, flexGrow: 0, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
                paddingHorizontal: t.s[2], borderRadius: t.r.pill, borderWidth: 1,
                borderColor: active ? t.brand : t.line, backgroundColor: active ? t.brand : t.surface }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
                style={{ color: active ? t.onBrand : t.ink, fontWeight: active ? '700' : '500', textAlign: 'center' }}>{stage} · {count}</Text>
            </Pressable>);
        })}
      </ScrollView>
      <FlatList
        data={visible}
        keyExtractor={(lead) => lead.id}
        contentContainerStyle={{ paddingBottom: t.s[4] }}
        renderItem={({ item: lead }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={tx('mobile.pipeline.openLead', { name: lead.name, stage: lead.stage })} onPress={() => openLead(lead.id)}
            style={{ ...card(), minHeight: 76, justifyContent: 'center' }}>
            <Text numberOfLines={1} style={{ color: t.ink, fontWeight: '700', fontSize: t.text.md }}>{lead.name}</Text>
            <Text numberOfLines={1} style={{ color: t.muted, fontSize: t.text.sm, marginTop: t.s[1] }}>
              {[lead.company, lead.temp].filter(Boolean).join(' · ') || tx('mobile.pipeline.noCompany')}
            </Text>
            {!!lead.valueMinor && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: t.brandInk, fontWeight: '700', marginTop: t.s[1] }}>{money(lead.valueMinor, lead.currency)}</Text>}
          </Pressable>)}
        ListEmptyComponent={<Text style={{ color: t.muted }}>{tx('mobile.pipeline.empty')}</Text>}
      />
    </View>);
}
