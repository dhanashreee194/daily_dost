import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { can } from '@simplecrm/shared';
import { BASE, getToken } from '../../app/session';
import { useSession } from '../../app/session-context';
import type { ScreenProps } from '../../app/routes';
import { card, h1, sub, t } from '../../ui/theme';

type Variant = { text: string; angle: string };
type Usage = { enabled: boolean; quota: number; used: number; remaining: number; resetsAt: string; costMicro: number };
type Segment = { count: number; segment: unknown };
const inputStyle = () => ({ minHeight: 48, borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3], color: t.ink, backgroundColor: t.surface, fontSize: 16 });

async function request<T>(path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  const token = await getToken();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (result as { error?: string }).error;
    if (response.status === 429) throw new Error("This month's AI requests are used up. They reset next month.");
    if (code === 'ai_not_enabled' || code === 'ai_disabled') throw new Error('AI is off for this workspace. An owner can turn it on in Settings.');
    if (code === 'ai_unavailable') throw new Error('AI is not responding right now. Try again in a minute.');
    throw new Error(code ?? 'Could not complete the request. Try again.');
  }
  return result as T;
}

/** Mobile counterpart to the web AI campaign and audience tools. */
export function MarketingScreen(_props: ScreenProps) {
  const role = useSession().user.role;
  const canCampaign = can(role, 'campaign:create');
  const [goal, setGoal] = useState('Festive offer for warm leads');
  const [audience, setAudience] = useState('Warm leads in Pune');
  const [language, setLanguage] = useState('English');
  const [description, setDescription] = useState('Hot leads worth more than 2 lakh');
  const [variants, setVariants] = useState<Variant[]>([]);
  const [segment, setSegment] = useState<Segment | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!can(role, 'ai:use')) return;
    void request<Usage>('/v1/marketing/ai/usage', 'GET').then(setUsage).catch(() => undefined);
  }, [role]);

  const run = async (action: () => Promise<void>) => {
    setError(''); setBusy(true);
    try { await action(); }
    catch (e) { setError((e as Error).message || 'Could not reach the server. Try again.'); }
    finally { setBusy(false); }
  };
  const buttonStyle = (primary = true) => ({ minHeight: 48, justifyContent: 'center' as const, alignItems: 'center' as const,
    paddingHorizontal: t.s[4], borderRadius: t.r.md, backgroundColor: primary ? t.brand : t.surface,
    borderWidth: primary ? 0 : 1, borderColor: t.line });
  const buttonText = (primary = true) => ({ color: primary ? t.onBrand : t.ink, fontWeight: '700' as const });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={8}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.s[4], paddingBottom: t.s[5] }}>
        <Text style={h1()}>Marketing</Text>
        <Text style={sub()}>Draft with AI, then review every message before sending.</Text>
        {!!error && <View accessibilityRole="alert" style={{ ...card(), backgroundColor: t.dangerSoft }}><Text style={{ color: t.danger, lineHeight: 21 }}>{error}</Text></View>}

        {canCampaign && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700', marginBottom: t.s[3] }}>Campaign copy</Text>
            <Text accessibilityRole="text" style={{ color: t.muted, marginBottom: t.s[1] }}>Goal</Text>
            <TextInput accessibilityLabel="Campaign goal" value={goal} onChangeText={setGoal} style={{ ...inputStyle(), marginBottom: t.s[3] }} />
            <Text style={{ color: t.muted, marginBottom: t.s[1] }}>Audience</Text>
            <TextInput accessibilityLabel="Campaign audience" value={audience} onChangeText={setAudience} style={{ ...inputStyle(), marginBottom: t.s[3] }} />
            <Text style={{ color: t.muted, marginBottom: t.s[2] }}>Language</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2], marginBottom: t.s[3] }}>
              {['English', 'Hindi', 'Marathi'].map((item) => {
                const selected = language === item;
                return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setLanguage(item)}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: t.s[3], borderRadius: t.r.pill,
                    backgroundColor: selected ? t.brandSoft : t.surface, borderWidth: 1, borderColor: selected ? t.brandInk : t.line }}>
                  <Text style={{ color: selected ? t.brandInk : t.ink }}>{item}</Text>
                </Pressable>;
              })}
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(async () => {
              const result = await request<{ variants: Variant[] }>('/v1/marketing/ai/copy', 'POST', { goal, audience, language });
              setVariants(result.variants);
            })} style={{ ...buttonStyle(), opacity: busy ? 0.65 : 1 }}>
              <Text style={buttonText()}>{busy ? 'Thinking…' : 'Generate 3 variants'}</Text>
            </Pressable>
            {variants.map((variant, index) => (
              <View key={`${variant.angle}-${index}`} style={{ ...card(), marginTop: t.s[3], marginBottom: 0, backgroundColor: t.surface2 }}>
                <Text style={{ color: t.brandInk, fontWeight: '700', marginBottom: t.s[2] }}>{variant.angle}</Text>
                <Text style={{ color: t.ink, lineHeight: 22 }}>{variant.text}</Text>
              </View>))}
          </View>)}

        {can(role, 'ai:use') && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700', marginBottom: t.s[3] }}>Audience builder</Text>
            <Text style={{ color: t.muted, marginBottom: t.s[1] }}>Describe the leads you want to reach</Text>
            <TextInput accessibilityLabel="Describe your audience" multiline value={description} onChangeText={setDescription}
              textAlignVertical="top" style={{ ...inputStyle(), minHeight: 104, marginBottom: t.s[3] }} />
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run(async () => {
              setSegment(await request<Segment>('/v1/marketing/ai/segment', 'POST', { description }));
            })} style={{ ...buttonStyle(), opacity: busy ? 0.65 : 1 }}>
              <Text style={buttonText()}>{busy ? 'Finding matches…' : 'Find matching leads'}</Text>
            </Pressable>
            {segment && <View style={{ ...card(), marginTop: t.s[3], marginBottom: 0, backgroundColor: t.surface2 }}>
              <Text style={{ color: t.brandInk, fontWeight: '700', marginBottom: t.s[2] }}>{segment.count} matching leads</Text>
              <Text style={{ color: t.ink, fontFamily: 'monospace', lineHeight: 19 }}>{JSON.stringify(segment.segment, null, 2)}</Text>
            </View>}
          </View>)}

        {can(role, 'ai:use') && usage && (
          <View style={card()}>
            <Text style={{ color: t.ink, fontSize: t.text.lg, fontWeight: '700' }}>AI usage this month</Text>
            {!usage.enabled && <Text style={{ color: t.muted, marginTop: t.s[2] }}>AI is off for this workspace.</Text>}
            <View accessibilityRole="progressbar" accessibilityLabel={`${usage.used} of ${usage.quota} AI requests used`}
              style={{ height: 9, borderRadius: 99, backgroundColor: t.surface2, marginTop: t.s[3], overflow: 'hidden' }}>
              <View style={{ height: 9, width: `${usage.quota ? Math.min(100, usage.used / usage.quota * 100) : 0}%`, backgroundColor: t.brand }} />
            </View>
            <Text style={{ color: t.ink, marginTop: t.s[2] }}>{usage.used} of {usage.quota} used · {usage.remaining} left</Text>
            <Text style={{ color: t.muted, fontSize: t.text.sm, marginTop: t.s[1] }}>Resets {new Date(usage.resetsAt).toLocaleDateString()}</Text>
          </View>)}
      </ScrollView>
    </KeyboardAvoidingView>);
}
