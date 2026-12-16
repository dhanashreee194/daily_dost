import { useEffect, useState } from 'react';
import { can } from '@simplecrm/shared';
import { aiCall, AiError } from '../../app/ai';
import { api } from '../../app/session';
import { useSession } from '../../app/session-context';
import { aiErrorMessage, useLocale } from '../../app/locale-context';

interface Usage {
  enabled: boolean; quota: number; used: number; remaining: number; resetsAt: string; costMicro: number;
  byFeature: { feature: string; runs: number; cached: number; failures: number; costMicro: number }[];
}
const FEATURE: Record<string, 'web.marketing.campaignFeature' | 'web.marketing.segmentFeature' | 'web.marketing.replyFeature' | 'web.marketing.nextStepsFeature'> = {
  campaign_copy: 'web.marketing.campaignFeature', segment: 'web.marketing.segmentFeature', reply_suggestions: 'web.marketing.replyFeature', next_action: 'web.marketing.nextStepsFeature',
};

/** B16 · C23's meter, for the people who pay for it. */
function AiUsage() {
  const { t, formatNumber, formatCurrency, formatDate } = useLocale();
  const [u, setU] = useState<Usage | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Usage>('/v1/marketing/ai/usage').then(setU).catch(() => setErr(navigator.onLine ? t('web.marketing.usageLoadError') : t('web.marketing.usageOffline'))); }, [t]);
  if (err) return <div className="panel"><h2>{t('web.marketing.usage')}</h2><small>{err}</small></div>;
  if (!u) return null;
  const pct = u.quota ? Math.min(100, Math.round((u.used / u.quota) * 100)) : 0;
  return (
    <div className="panel"><h2>{t('web.marketing.usageMonth')}</h2>
      {!u.enabled && <div className="note">{t('web.marketing.aiOff')}</div>}
      <div role="meter" aria-valuemin={0} aria-valuemax={u.quota} aria-valuenow={u.used} aria-label={t('web.marketing.aiRequests')} className="meter">
        <div style={{ width: `${pct}%` }} className={pct >= 90 ? 'hot' : ''} />
      </div>
      <div>{t('web.marketing.requestsUsed', { used: formatNumber(u.used), quota: formatNumber(u.quota), remaining: formatNumber(u.remaining), date: formatDate(u.resetsAt) })}</div>
      <small>{t('web.marketing.costSoFar', { cost: formatCurrency(u.costMicro / 1e6, 'USD', { maximumFractionDigits: 2 }) })}</small>
      {u.byFeature.length > 0 && (
        <table className="usage"><thead><tr><th>{t('web.marketing.tool')}</th><th>{t('web.marketing.used')}</th><th>{t('web.marketing.cached')}</th><th>{t('web.marketing.failed')}</th><th>{t('web.marketing.cost')}</th></tr></thead>
          <tbody>{u.byFeature.map((f) => (
            <tr key={f.feature}><td>{FEATURE[f.feature] ? t(FEATURE[f.feature]) : f.feature}</td><td>{formatNumber(f.runs)}</td><td>{formatNumber(f.cached)}</td><td>{formatNumber(f.failures)}</td><td>{formatCurrency(f.costMicro / 1e6, 'USD', { maximumFractionDigits: 2 })}</td></tr>))}
          </tbody></table>)}
    </div>
  );
}

/** Online-only AI tools (the app shows a clear message when offline). */
export function Marketing() {
  const { t, tPlural } = useLocale();
  const role = useSession().user.role;
  const [goal, setGoal] = useState(() => t('web.marketing.sampleGoal'));
  const [audience, setAudience] = useState(() => t('web.marketing.sampleAudience'));
  const [lang, setLang] = useState('English');
  const [variants, setVariants] = useState<{ text: string; angle: string }[]>([]);
  const [desc, setDesc] = useState(() => t('web.marketing.sampleDescription'));
  const [seg, setSeg] = useState<{ count: number; segment: unknown } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setErr(''); setBusy(true);
    try { await fn(); } catch (error) { setErr(error instanceof AiError ? aiErrorMessage(error.code, t) : t('web.marketing.requestFailed')); }
    setBusy(false);
  };

  return (
    <section><h1>{t('web.marketing.title')}</h1><div className="sub">{t('web.marketing.intro')}</div>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="layout">
        {can(role, 'campaign:create') && (
          <div className="panel"><h2>{t('web.marketing.campaignCopy')}</h2>
            <div className="form">
              <div><label htmlFor="g">{t('web.marketing.goal')}</label><input id="g" value={goal} onChange={(e) => setGoal(e.target.value)} /></div>
              <div><label htmlFor="a">{t('web.marketing.audience')}</label><input id="a" value={audience} onChange={(e) => setAudience(e.target.value)} /></div>
              <div><label htmlFor="l">{t('web.marketing.language')}</label><select id="l" value={lang} onChange={(e) => setLang(e.target.value)}><option value="English">{t('web.marketing.english')}</option><option value="Hindi">{t('web.marketing.hindi')}</option><option value="Marathi">{t('web.marketing.marathi')}</option></select></div>
              <button className="btn primary" disabled={busy} onClick={() => run(async () => setVariants((await aiCall<{ variants: typeof variants }>('/v1/marketing/ai/copy', { goal, audience, language: lang })).variants))}>
                {busy ? t('web.marketing.thinking') : t('web.marketing.generateVariants')}</button>
            </div>
            {variants.map((v, i) => <div className="note" key={i}><span className="chip">{v.angle}</span><br />{v.text}</div>)}
          </div>)}
        {can(role, 'ai:use') && (
          <div className="panel"><h2>{t('web.marketing.audienceBuilder')}</h2>
            <div className="form">
              <div><label htmlFor="d">{t('web.marketing.describeAudience')}</label><textarea id="d" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
              <button className="btn primary" disabled={busy} onClick={() => run(async () => setSeg(await aiCall('/v1/marketing/ai/segment', { description: desc })))}>{t('web.marketing.findLeads')}</button>
            </div>
            {seg && <div className="note"><b>{tPlural('web.marketing.matchingLeads', seg.count)}</b><pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(seg.segment, null, 2)}</pre></div>}
          </div>)}
        {can(role, 'ai:use') && <AiUsage />}
      </div>
    </section>
  );
}
