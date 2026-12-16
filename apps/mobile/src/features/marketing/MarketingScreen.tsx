import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { can, createTranslator } from '@simplecrm/shared';
import { BASE, getToken } from '../../app/session';
import { useSession } from '../../app/session-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

type Variant = { text: string; angle: string };
type Usage = { enabled: boolean; quota: number; used: number; remaining: number; resetsAt: string; costMicro: number };
type Segment = { count: number; segment: unknown };
const inputStyle = () => ({ minHeight: 48, borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], color: t.ink, backgroundColor: t.surface, fontSize: 16 });

async function request<T>(path: string, method: 'GET' | 'POST', translate: (key: 'mobile.marketing.quotaError' | 'mobile.marketing.disabledError' | 'mobile.marketing.unavailableError' | 'mobile.marketing.requestError') => string, body?: unknown): Promise<T> {
  const token = await getToken();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (result as { error?: string }).error;
    if (response.status === 429) throw new Error(translate('mobile.marketing.quotaError'));
    if (code === 'ai_not_enabled' || code === 'ai_disabled') throw new Error(translate('mobile.marketing.disabledError'));
    if (code === 'ai_unavailable') throw new Error(translate('mobile.marketing.unavailableError'));
    throw new Error(translate('mobile.marketing.requestError'));
  }
  return result as T;
}

/** Mobile counterpart to the web AI campaign and audience tools. */
export function MarketingScreen(_props: ScreenProps) {
  const { t: tx, tPlural, locale } = useLocale();
  const role = useSession().user.role;
  const canCampaign = can(role, 'campaign:create');
  const [goal, setGoal] = useState(() => tx('mobile.marketing.goalDefault'));
  const [audience, setAudience] = useState(() => tx('mobile.marketing.audienceDefault'));
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [description, setDescription] = useState(() => tx('mobile.marketing.descriptionDefault'));
  const [variants, setVariants] = useState<Variant[]>([]);
  const [segment, setSegment] = useState<Segment | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const previousLocale = useRef(locale);

  useEffect(() => {
    const prior = previousLocale.current;
    const previous = createTranslator(prior);
    if (goal === previous.t('mobile.marketing.goalDefault')) setGoal(tx('mobile.marketing.goalDefault'));
    if (audience === previous.t('mobile.marketing.audienceDefault')) setAudience(tx('mobile.marketing.audienceDefault'));
    if (description === previous.t('mobile.marketing.descriptionDefault')) setDescription(tx('mobile.marketing.descriptionDefault'));
    previousLocale.current = locale;
  }, [locale, tx, goal, audience, description]);

  useEffect(() => {
    if (!can(role, 'ai:use')) return;
    void request<Usage>('/v1/marketing/ai/usage', 'GET', (key) => tx(key)).then(setUsage).catch(() => undefined);
  }, [role]);

  const run = async (action: () => Promise<void>) => {
    setError(''); setBusy(true);
    try { await action(); }
    catch { setError(tx('mobile.marketing.serverError')); }
    finally { setBusy(false); }
  };
  const buttonStyle = (primary = true) => ({ minHeight: 48, justifyContent: 'center' as const, alignItems: 'center' as const,
    paddingHorizontal: t.s[4], borderRadius: t.r.md, backgroundColor: primary ? t.brand : t.surface,
    borderWidth: primary ? 0 : 1, borderColor: t.line });
  const buttonText = (primary = true) => ({ color: primary ? t.onBrand : t.ink, fontWeight: '700' as const });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={8}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.s[4], paddingBottom: t.s[5] }}>
        <Text style={h1()}>{tx('mobile.marketing.title')}</Text>
        <Text style={sub()}>{tx('mobile.marketing.subtitle')}</Text>
        {!!error && <View accessibilityRole="alert" style={{ ...card(), backgroundColor: t.dangerSoft }}><Text style={{ color: t.danger, lineHeight: 21 }}>{error}</Text></View>}

        {canCampaign && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700', marginBottom: t.s[3] }}>{tx('mobile.marketing.campaign')}</Text>
            <Text accessibilityRole="text" style={{ color: t.muted, marginBottom: t.s[1] }}>{tx('mobile.marketing.goal')}</Text>
            <TextInput accessibilityLabel={tx('mobile.marketing.goalLabel')} value={goal} onChangeText={setGoal} style={{ ...inputStyle(), marginBottom: t.s[3] }} />
            <Text style={{ color: t.muted, marginBottom: t.s[1] }}>{tx('mobile.marketing.audience')}</Text>
            <TextInput accessibilityLabel={tx('mobile.marketing.audienceLabel')} value={audience} onChangeText={setAudience} style={{ ...inputStyle(), marginBottom: t.s[3] }} />
            <Text style={{ color: t.muted, marginBottom: t.s[2] }}>{tx('mobile.marketing.language')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2], marginBottom: t.s[3] }}>
              {(['en', 'hi', 'mr'] as const).map((item) => {
                const selected = language === item;
                return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setLanguage(item)}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: t.s[3], borderRadius: t.r.pill,
                    backgroundColor: selected ? t.brandSoft : t.surface, borderWidth: 1, borderColor: selected ? t.brandInk : t.line }}>
                  <Text style={{ color: selected ? t.brandInk : t.ink }}>{tx(`mobile.languages.${item}` as 'mobile.languages.en' | 'mobile.languages.hi' | 'mobile.languages.mr')}</Text>
                </Pressable>;
              })}
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(async () => {
              const languageName = { en: 'English', hi: 'Hindi', mr: 'Marathi' }[language];
              const result = await request<{ variants: Variant[] }>('/v1/marketing/ai/copy', 'POST', (key) => tx(key), { goal, audience, language: languageName });
              setVariants(result.variants);
            })} style={{ ...buttonStyle(), opacity: busy ? 0.65 : 1 }}>
              <Text style={buttonText()}>{busy ? tx('mobile.marketing.thinking') : tx('mobile.marketing.generate')}</Text>
            </Pressable>
            {variants.map((variant, index) => (
              <View key={`${variant.angle}-${index}`} style={{ ...card(), marginTop: t.s[3], marginBottom: 0, backgroundColor: t.surface2 }}>
                <Text style={{ color: t.brandInk, fontWeight: '700', marginBottom: t.s[2] }}>{variant.angle}</Text>
                <Text style={{ color: t.ink, lineHeight: 22 }}>{variant.text}</Text>
              </View>))}
          </View>)}

        {can(role, 'ai:use') && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700', marginBottom: t.s[3] }}>{tx('mobile.marketing.audienceBuilder')}</Text>
            <Text style={{ color: t.muted, marginBottom: t.s[1] }}>{tx('mobile.marketing.describeAudience')}</Text>
            <TextInput accessibilityLabel={tx('mobile.marketing.describeLabel')} multiline value={description} onChangeText={setDescription}
              textAlignVertical="top" style={{ ...inputStyle(), minHeight: 104, marginBottom: t.s[3] }} />
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(async () => {
              setSegment(await request<Segment>('/v1/marketing/ai/segment', 'POST', (key) => tx(key), { description }));
            })} style={{ ...buttonStyle(), opacity: busy ? 0.65 : 1 }}>
              <Text style={buttonText()}>{busy ? tx('mobile.marketing.finding') : tx('mobile.marketing.findMatches')}</Text>
            </Pressable>
            {segment && <View style={{ ...card(), marginTop: t.s[3], marginBottom: 0, backgroundColor: t.surface2 }}>
              <Text style={{ color: t.brandInk, fontWeight: '700', marginBottom: t.s[2] }}>{tPlural('mobile.marketing.matchingLeads', segment.count)}</Text>
              <Text style={{ color: t.ink, fontFamily: 'monospace', lineHeight: 19 }}>{JSON.stringify(segment.segment, null, 2)}</Text>
            </View>}
          </View>)}

        {can(role, 'ai:use') && usage && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700' }}>{tx('mobile.marketing.aiUsage')}</Text>
            {!usage.enabled && <Text style={{ color: t.muted, marginTop: t.s[2] }}>{tx('mobile.marketing.aiOff')}</Text>}
            <View accessibilityRole="progressbar" accessibilityLabel={tx('mobile.marketing.requestsUsed', { used: usage.used, quota: usage.quota })}
              style={{ height: 9, borderRadius: 99, backgroundColor: t.surface2, marginTop: t.s[3], overflow: 'hidden' }}>
              <View style={{ height: 9, width: `${usage.quota ? Math.min(100, usage.used / usage.quota * 100) : 0}%`, backgroundColor: t.brand }} />
            </View>
            <Text style={{ color: t.ink, marginTop: t.s[2] }}>{tx('mobile.marketing.usage', { used: usage.used, quota: usage.quota, remaining: usage.remaining })}</Text>
            <Text style={{ color: t.muted, fontSize: t.text.sm, marginTop: t.s[1] }}>{tx('mobile.marketing.resets', { date: new Intl.DateTimeFormat(`${locale}-IN`).format(new Date(usage.resetsAt)) })}</Text>
          </View>)}
      </ScrollView>
    </KeyboardAvoidingView>);
}
