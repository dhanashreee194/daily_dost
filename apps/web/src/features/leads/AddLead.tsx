import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { draftToLeadPatch, emptyLeadDraft, normaliseTag, TEMPERATURES, type LeadDraft, type LeadFormErrors } from '@simplecrm/shared';
import { api } from '../../app/session';
import { useSettings } from '../../app/settings-context';
import type { Lead } from '../../app/types';
import { engine, useRows } from '../../sync/store';
import { Modal } from '../../ui/Modal';
import { useLocale } from '../../app/locale-context';

interface Candidate { id: string; name: string; company: string | null; phone: string | null; stage: string; visible: boolean }

/** B6 · Chips for the tags on this lead, plus a box that suggests the workspace's own. */
function TagsEditor({ value, onChange, suggestions, error }: { value: string[]; onChange: (t: string[]) => void; suggestions: string[]; error?: string }) {
  const { t } = useLocale();
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const t = normaliseTag(raw);
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  const listId = 'lead-tag-suggestions';
  return (
    <div>
      <label htmlFor="lead-tags">{t('web.leadForm.tags')}</label>
      <div className="tags-edit">
        {value.map((tag) => (
          <button key={tag} type="button" className="fchip on" aria-label={t('web.leadForm.removeTag', { tag })} onClick={() => onChange(value.filter((x) => x !== tag))}>#{tag} ✕</button>))}
        <input id="lead-tags" list={listId} placeholder={value.length ? t('web.leadForm.addAnotherTag') : t('web.leadForm.typeTag')} value={text}
          aria-invalid={!!error} aria-describedby={error ? 'lead-tags-err' : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); }
            else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => text && add(text)} />
        <datalist id={listId}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      {error && <div className="field-err" id="lead-tags-err">{error}</div>}
    </div>
  );
}

/**
 * M4b · B6 · Lead capture: the full field set, checked on the device by the same schema and in the
 * same words as the server (`draftToLeadPatch`), so a lead that saves here is never refused later.
 *
 * A13 · The duplicate check runs while the rep types, and is never in the way: it cannot fail the
 * form, it is skipped when the device is offline, and the only thing it does is say "this may
 * already be here" before the rep spends ten minutes typing a second copy.
 */
export function AddLead({ owner, onClose }: { owner: string; onClose: () => void }) {
  const { t } = useLocale();
  const settings = useSettings();
  const leads = useRows<Lead>('leads');
  const [d, setD] = useState<LeadDraft>(() => emptyLeadDraft({ stage: settings.stages[0], currency: settings.currency, ownerId: owner }));
  const [errors, setErrors] = useState<LeadFormErrors>({});
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [dupes, setDupes] = useState<Candidate[]>([]);
  const seq = useRef(0);

  // After the first attempt, re-check on every keystroke so a fixed field clears its message.
  const set = (patch: Partial<LeadDraft>) => {
    const next = { ...d, ...patch };
    setD(next);
    if (tried) { const r = draftToLeadPatch(next, settings); setErrors(r.ok ? {} : r.errors); }
  };
  const tagSuggestions = useMemo(() => [...new Set([...settings.tags, ...leads.flatMap((l) => l.tags ?? [])])].sort(), [settings.tags, leads]);

  const phone = d.phone.trim(), email = d.email.trim(), name = d.name.trim(), company = d.company.trim();
  useEffect(() => {
    if (phone.replace(/\D/g, '').length < 7 && !email.includes('@') && !(name.length > 2 && company.length > 1)) { setDupes([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await api<{ candidates: Candidate[] }>('/v1/leads/dedupe-check', {
          method: 'POST', body: JSON.stringify({ phone: phone || null, email: email || null, name: name || null, company: company || null }),
        });
        if (mine === seq.current) setDupes(r.candidates);
      } catch { /* offline, or no permission: the check is advisory */ }
    }, 400);
    return () => clearTimeout(t);
  }, [phone, email, name, company]);

  const field = (k: keyof LeadDraft, labelText: string, input: ReactElement) => (
    <div className={errors[k] ? 'has-err' : undefined}>
      <label htmlFor={`lead-${k}`}>{labelText}</label>
      {input}
      {errors[k] && <div className="field-err" id={`lead-${k}-err`} role="alert">{translateLeadError(errors[k], t)}</div>}
    </div>
  );
  const aria = (k: keyof LeadDraft) => ({ id: `lead-${k}`, 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `lead-${k}-err` : undefined });
  const txt = (k: 'name' | 'company' | 'phone' | 'email' | 'interest' | 'nextAction', type = 'text', extra = {}) => (
    <input {...aria(k)} type={type} value={d[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<LeadDraft>)} {...extra} />
  );

  return (
    <Modal title={t('web.leadForm.addTitle')} onClose={onClose}>
      <form className="form lead-form" noValidate onSubmit={async (e) => {
        e.preventDefault();
        setTried(true); setSaveError('');
        const r = draftToLeadPatch(d, settings);
        if (!r.ok) {
          setErrors(r.errors);
          (document.querySelector('.lead-form [aria-invalid="true"]') as HTMLElement | null)?.focus();
          return;
        }
        try { await engine!.create('leads', r.patch); onClose(); }
        catch { setSaveError(t('web.leadForm.saveFailed')); } // B3: e.g. offline window has run out
      }}>
        <div className="grid2">
          {field('name', t('web.leadForm.name'), txt('name', 'text', { autoComplete: 'off', required: true }))}
          {field('company', t('web.leadForm.company'), txt('company'))}
          {field('phone', t('web.leadForm.phone'), txt('phone', 'tel', { inputMode: 'tel', placeholder: '+91 98765 43210' }))}
          {field('email', t('web.leadForm.email'), txt('email', 'email', { inputMode: 'email' }))}
        </div>
        {field('interest', t('web.leadForm.interest'), txt('interest'))}
        <div className="grid3">
          {field('stage', t('web.leadForm.stage'), (
            <select {...aria('stage')} value={d.stage} onChange={(e) => set({ stage: e.target.value })}>
              {settings.stages.filter((s) => s !== settings.lostStage).map((s) => <option key={s}>{s}</option>)}{/* B9: lost is set with its reason, from the lead */}
            </select>))}
          {field('temp', t('web.leadForm.temperature'), (
            <select {...aria('temp')} value={d.temp} onChange={(e) => set({ temp: e.target.value })}>
              {TEMPERATURES.map((temp) => <option key={temp} value={temp}>{t(({ Hot: 'web.leadList.hot', Warm: 'web.leadList.warm', Cold: 'web.leadList.cold' } as const)[temp])}</option>)}
            </select>))}
          {field('source', t('web.leadForm.source'), (
            <select {...aria('source')} value={d.source} onChange={(e) => set({ source: e.target.value })}>
              <option value="">{t('web.leadForm.unknown')}</option>
              {settings.sources.map((s) => <option key={s}>{s}</option>)}
            </select>))}
        </div>
        <div className="grid2">
          {field('value', t('web.leadForm.potentialValue', { currency: d.currency }), (
            <input {...aria('value')} inputMode="decimal" placeholder="0" value={d.value} onChange={(e) => set({ value: e.target.value })} />))}
          {field('nextActionAt', t('web.leadForm.nextActionOn'), (
            <input {...aria('nextActionAt')} type="datetime-local" value={d.nextActionAt} onChange={(e) => set({ nextActionAt: e.target.value })} />))}
        </div>
        {field('nextAction', t('web.leadForm.nextAction'), txt('nextAction', 'text', { placeholder: t('web.leadForm.quotePlaceholder') }))}
        <TagsEditor value={d.tags} suggestions={tagSuggestions} error={errors.tags} onChange={(tags) => set({ tags })} />
        {field('note', t('web.leadForm.note'), (
          <textarea {...aria('note')} rows={3} value={d.note} onChange={(e) => set({ note: e.target.value })} />))}
        <label className="check">
          <input type="checkbox" checked={d.waOptIn} onChange={(e) => set({ waOptIn: e.target.checked })} />
          {' '}{t('web.leadForm.whatsappConsent')}
        </label>

        {dupes.length > 0 && (
          <div className="note" role="status">
            <b>{t('web.leadForm.duplicateTitle')}</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {dupes.slice(0, 3).map((x) => (
                <li key={x.id}>
                  {x.visible
                    ? <>{x.name}{x.company ? ` · ${x.company}` : ''} <span className="pill">{x.stage}</span></>
                    : <>{t('web.leadForm.duplicateHidden')}</>}
                </li>))}
            </ul>
            <small>{t('web.leadForm.duplicateCanSave')}</small>
          </div>)}
        {Object.keys(errors).length > 0 && <div className="err" role="alert">{Object.keys(errors).length === 1 ? t('web.leadForm.fixOneField') : t('web.leadForm.fixFields', { count: Object.keys(errors).length })}</div>}
        {saveError && <div className="err" role="alert">{saveError}</div>}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>{t('web.tasks.cancel')}</button>
          <button className="btn primary">{t('web.leadForm.saveLead')}</button>
        </div>
      </form>
    </Modal>
  );
}

function translateLeadError(message: string, t: ReturnType<typeof useLocale>['t']) {
  const exact: Record<string, Parameters<typeof t>[0]> = {
    'Enter a name.': 'web.leadForm.enterName',
    'A name can be at most 200 characters.': 'web.leadForm.nameLong',
    'Enter a phone number: 6 to 20 digits, with + ( ) - and spaces allowed.': 'web.leadForm.phoneInvalid',
    'Enter an email address like name@example.com.': 'web.leadForm.emailInvalid',
    'Choose a stage.': 'web.leadForm.stageInvalid',
    'Enter an amount of zero or more, like 150000.': 'web.leadForm.valueInvalid',
    'Use a three-letter currency code, like INR.': 'web.leadForm.currencyInvalid',
    'Enter a date and time for the next action.': 'web.leadForm.dateInvalid',
    'A tag can be at most 40 characters.': 'web.leadForm.tagLong',
    'A lead can have at most 30 tags.': 'web.leadForm.tooManyTags',
    'Choose Hot, Warm or Cold.': 'web.leadForm.chooseTemperature',
    'Choose one of this workspace’s sources.': 'web.leadForm.chooseSource',
  };
  if (exact[message]) return t(exact[message]);
  const long = /^This can be at most (\d+) characters\.$/.exec(message);
  return long ? t('web.leadForm.textTooLong', { count: long[1] }) : t('web.leadForm.genericError');
}
