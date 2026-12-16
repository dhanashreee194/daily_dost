import { useState } from 'react';
import { login, type Session } from '../../app/session';
import { LanguageSelector, useLocale } from '../../app/locale-context';

/** M1 · Sign-in. Owns nothing but the form; token handling lives in app/session.ts. */
export function Login({ onDone, notice }: { onDone: (s: Session) => void; notice?: string }) {
  const { t } = useLocale();
  const [f, setF] = useState({ tenant: 'demo', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault(); setErr(''); setBusy(true);
      try { onDone(await login(f.tenant, f.email, f.password)); }
      catch { setErr(t('web.login.failed')); }
      finally { setBusy(false); }
    }}>
      <div className="logo"><span>●</span> SimpleCRM</div>
      <LanguageSelector />
      {notice && <div className="note" role="status">{notice}</div>}
      <div className="form">
        <div><label htmlFor="t">{t('web.login.workspace')}</label><input id="t" value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value })} required /></div>
        <div><label htmlFor="e">{t('web.login.email')}</label><input id="e" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
        <div><label htmlFor="p">{t('web.login.password')}</label><input id="p" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn primary" disabled={busy}>{busy ? t('web.login.signingIn') : t('web.login.signIn')}</button>
      </div>
    </form>
  );
}
