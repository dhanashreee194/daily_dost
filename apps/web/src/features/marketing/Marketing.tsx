import { useState } from 'react';
import { can } from '@simplecrm/shared';
import { api } from '../../app/session';
import { useSession } from '../../app/session-context';

/** Online-only AI tools (the app shows a clear message when offline). */
export function Marketing() {
  const role = useSession().user.role;
  const [goal, setGoal] = useState('Festive offer for warm leads');
  const [audience, setAudience] = useState('Warm leads in Pune');
  const [lang, setLang] = useState('English');
  const [variants, setVariants] = useState<{ text: string; angle: string }[]>([]);
  const [desc, setDesc] = useState('hot leads worth more than 2 lakh');
  const [seg, setSeg] = useState<{ count: number; segment: unknown } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setErr(''); setBusy(true);
    try { await fn(); } catch (e) { setErr(navigator.onLine ? (e as Error).message : 'You are offline. AI needs an internet connection.'); }
    setBusy(false);
  };

  return (
    <section><h1>Marketing</h1><div className="sub">AI helps you draft — you review and approve before anything is sent.</div>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="layout">
        {can(role, 'campaign:create') && (
          <div className="panel"><h2>Campaign copy</h2>
            <div className="form">
              <div><label htmlFor="g">Goal</label><input id="g" value={goal} onChange={(e) => setGoal(e.target.value)} /></div>
              <div><label htmlFor="a">Audience</label><input id="a" value={audience} onChange={(e) => setAudience(e.target.value)} /></div>
              <div><label htmlFor="l">Language</label><select id="l" value={lang} onChange={(e) => setLang(e.target.value)}><option>English</option><option>Hindi</option><option>Marathi</option></select></div>
              <button className="btn primary" disabled={busy} onClick={() => run(async () => setVariants((await api<{ variants: typeof variants }>('/v1/marketing/ai/copy', { method: 'POST', body: JSON.stringify({ goal, audience, language: lang }) })).variants))}>
                {busy ? 'Thinking…' : 'Generate 3 variants'}</button>
            </div>
            {variants.map((v, i) => <div className="note" key={i}><span className="chip">{v.angle}</span><br />{v.text}</div>)}
          </div>)}
        {can(role, 'ai:use') && (
          <div className="panel"><h2>Audience builder</h2>
            <div className="form">
              <div><label htmlFor="d">Describe your audience</label><textarea id="d" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
              <button className="btn primary" disabled={busy} onClick={() => run(async () => setSeg(await api('/v1/marketing/ai/segment', { method: 'POST', body: JSON.stringify({ description: desc }) })))}>Find matching leads</button>
            </div>
            {seg && <div className="note"><b>{seg.count} matching leads</b><pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(seg.segment, null, 2)}</pre></div>}
          </div>)}
      </div>
    </section>
  );
}
