import { useState, type ComponentProps } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import {
  changedLeadFields, draftToLeadPatch, emptyLeadDraft, leadToDraft, normaliseTag, TEMPERATURES, LEAD_MESSAGES, type LeadDraft, type LeadFormErrors,
} from '@simplecrm/shared';
import { useSettings } from '../../app/settings-context';
import { h1, sub, t } from '../../ui/theme';
import { useLocale } from '../../app/locale-context';

const input = () => ({
  borderWidth: 1, borderColor: t.line, borderRadius: t.r.md, padding: t.s[3],
  backgroundColor: t.surface, color: t.ink, minHeight: 48, fontSize: 16,
});

function Chips({ label, options, value, onChange, error, allowNone, displayOption }: {
  label: string; options: readonly string[]; value: string; onChange: (v: string) => void; error?: string; allowNone?: string; displayOption?: (value: string) => string;
}) {
  const all = allowNone ? ['', ...options] : options;
  return (
    <View style={{ marginBottom: t.s[3] }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[1] }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.s[2] }}>
        {all.map((o) => {
          const on = o === value;
          return (
            <Pressable key={o || 'none'} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o)}
              style={{ paddingVertical: t.s[2], paddingHorizontal: t.s[3], borderRadius: t.r.pill, minHeight: 44, justifyContent: 'center',
                backgroundColor: on ? t.brand : t.surface, borderWidth: 1, borderColor: on ? t.brand : t.line }}>
              <Text style={{ color: on ? t.onBrand : t.ink }}>{o ? displayOption?.(o) ?? o : allowNone}</Text>
            </Pressable>);
        })}
      </View>
      {error ? <Text style={{ color: t.danger, marginTop: t.s[1] }} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

/**
 * C4 · Add or edit a lead on the phone. The same rules and the same messages as the web form and
 * the server (B6's `draftToLeadPatch`), so a lead saved here is never refused later. An edit sends
 * only the fields that changed (`changedLeadFields`), so it cannot undo a teammate's newer change
 * to a field this person never touched. Saves go to the phone first and sync when they can.
 */
export function LeadForm({ lead, ownerId, onSave, onCancel }: {
  lead?: Record<string, unknown> & { id: string };
  ownerId: string;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const { t: tx } = useLocale();
  const translateError = (message?: string) => {
    if (!message) return '';
    const known = new Map<string, Parameters<typeof tx>[0]>([
      [LEAD_MESSAGES.name, 'mobile.formErrors.name'], [LEAD_MESSAGES.nameLong, 'mobile.formErrors.nameLong'],
      [LEAD_MESSAGES.phone, 'mobile.formErrors.phone'], [LEAD_MESSAGES.email, 'mobile.formErrors.email'],
      [LEAD_MESSAGES.stage, 'mobile.formErrors.stage'], [LEAD_MESSAGES.value, 'mobile.formErrors.value'],
      [LEAD_MESSAGES.currency, 'mobile.formErrors.currency'], [LEAD_MESSAGES.nextActionAt, 'mobile.formErrors.nextActionAt'],
      [LEAD_MESSAGES.tag, 'mobile.formErrors.tag'], [LEAD_MESSAGES.tags, 'mobile.formErrors.tags'],
      ['Choose Hot, Warm or Cold.', 'mobile.formErrors.chooseTemp'],
      ['Choose one of this workspace’s sources.', 'mobile.formErrors.chooseSource'],
    ]);
    const key = known.get(message);
    if (key) return tx(key);
    const limit = message.match(/^This can be at most (\d+) characters\.$/);
    return limit ? tx('mobile.formErrors.long', { count: Number(limit[1]) }) : tx('mobile.errors.validation');
  };
  const settings = useSettings();
  const [d, setD] = useState<LeadDraft>(() => lead ? leadToDraft(lead) : emptyLeadDraft({ stage: settings.stages[0], currency: settings.currency, ownerId }));
  const [errors, setErrors] = useState<LeadFormErrors>({});
  const [tried, setTried] = useState(false);
  const [tagText, setTagText] = useState(d.tags.join(', '));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');

  const set = (p: Partial<LeadDraft>) => {
    const next = { ...d, ...p };
    setD(next);
    if (tried) { const r = draftToLeadPatch(next, settings); setErrors(r.ok ? {} : r.errors); }
  };
  const text = (k: 'name' | 'company' | 'phone' | 'email' | 'interest' | 'value' | 'nextAction' | 'note', label: string,
    extra: Partial<ComponentProps<typeof TextInput>> = {}) => (
    <View style={{ marginBottom: t.s[3] }}>
      <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[1] }}>{label}</Text>
      <TextInput value={d[k]} onChangeText={(v) => set({ [k]: v } as Partial<LeadDraft>)} accessibilityLabel={label}
        style={{ ...input(), borderColor: errors[k] ? t.danger : t.line }} {...extra} />
      {errors[k] ? <Text style={{ color: t.danger, marginTop: t.s[1] }} accessibilityLiveRegion="polite">{translateError(errors[k])}</Text> : null}
    </View>
  );

  const save = async () => {
    setTried(true); setFailed('');
    const draft = { ...d, tags: tagText.split(',').map(normaliseTag).filter(Boolean) };
    const r = draftToLeadPatch(draft, settings);
    if (!r.ok) { setErrors(r.errors); return; }
    const patch = lead ? changedLeadFields(lead, r.patch) : r.patch;
    if (lead && !Object.keys(patch).length) { onCancel(); return; }
    setSaving(true);
    try { await onSave(patch); }
    catch (e) { setFailed((e as Error).message || 'Could not save.'); }
    finally { setSaving(false); }
  };
  const nErr = Object.keys(errors).length;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={8}>
    <ScrollView contentContainerStyle={{ padding: t.s[4], backgroundColor: t.bg, flexGrow: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <Text style={h1()}>{lead ? `${tx('mobile.leads.edit')} ${String(lead.name ?? tx('mobile.leads.leadNoun'))}` : tx('mobile.leads.add')}</Text>
      <Text style={sub()}>{tx('mobile.leads.savedOffline')}</Text>
      {text('name', tx('mobile.leads.name'), { autoFocus: !lead, autoCapitalize: 'words' })}
      {text('company', tx('mobile.leads.company'))}
      {text('phone', tx('mobile.leads.phone'), { keyboardType: 'phone-pad', placeholder: tx('mobile.leads.phoneExample') })}
      {text('email', tx('mobile.leads.email'), { keyboardType: 'email-address', autoCapitalize: 'none' })}
      {text('interest', tx('mobile.leads.interestedIn'))}
      <Chips label={tx('mobile.leads.stage')} options={settings.stages.filter((s) => s !== settings.lostStage || s === lead?.stage)} value={d.stage} onChange={(stage) => set({ stage })} error={translateError(errors.stage)} />
      <Chips label={tx('mobile.leads.temperature')} options={TEMPERATURES} value={d.temp} onChange={(temp) => set({ temp })} error={translateError(errors.temp)}
        displayOption={(temp) => tx(`mobile.leads.temperatureValues.${temp}` as 'mobile.leads.temperatureValues.Hot' | 'mobile.leads.temperatureValues.Warm' | 'mobile.leads.temperatureValues.Cold')} />
      <Chips label={tx('mobile.leads.source')} options={settings.sources} value={d.source} onChange={(source) => set({ source })} error={translateError(errors.source)} allowNone={tx('mobile.leads.notKnown')} />
      {text('value', tx('mobile.leads.potentialValue', { currency: d.currency }), { keyboardType: 'decimal-pad', placeholder: '0' })}
      {text('nextAction', tx('mobile.leads.nextAction'), { placeholder: tx('mobile.leads.nextActionExample') })}
      <View style={{ marginBottom: t.s[3] }}>
        <Text style={{ fontWeight: '700', color: t.ink, marginBottom: t.s[1] }}>{tx('mobile.leads.tags')}</Text>
        <TextInput value={tagText} onChangeText={setTagText} accessibilityLabel={tx('mobile.leads.tagsAccessibility')} placeholder={tx('mobile.leads.tagsExample')}
          autoCapitalize="none" style={{ ...input, borderColor: errors.tags ? t.danger : t.line }} />
        {errors.tags ? <Text style={{ color: t.danger, marginTop: t.s[1] }}>{translateError(errors.tags)}</Text> : null}
      </View>
      {text('note', tx('mobile.leads.note'), { multiline: true, style: { ...input, minHeight: 88, textAlignVertical: 'top' } })}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: t.s[3] }}>
        <Text style={{ color: t.ink, flex: 1 }}>{tx('mobile.leads.whatsappConsent')}</Text>
        <Switch value={d.waOptIn} onValueChange={(waOptIn) => set({ waOptIn })} accessibilityLabel={tx('mobile.leads.whatsappLabel')} />
      </View>

      {nErr > 0 && <Text style={{ color: t.danger, marginBottom: t.s[2] }} accessibilityLiveRegion="assertive">{nErr === 1 ? tx('mobile.leads.fixField') : tx('mobile.leads.fixFields', { count: nErr })}</Text>}
      {failed ? <Text style={{ color: t.danger, marginBottom: t.s[2] }}>{tx('mobile.leads.saveFailed')}</Text> : null}
      <View style={{ flexDirection: 'row', gap: t.s[3] }}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={{ flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
          <Text style={{ color: t.muted, fontWeight: '700' }}>{tx('common.cancel')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={saving} onPress={() => void save()}
          style={{ flex: 1, backgroundColor: t.brand, borderRadius: t.r.md, alignItems: 'center', minHeight: 48, justifyContent: 'center', opacity: saving ? 0.6 : 1 }}>
          <Text style={{ color: t.onBrand, fontWeight: '700' }}>{saving ? tx('mobile.leads.saving') : tx('common.save')}</Text>
        </Pressable>
      </View>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}
