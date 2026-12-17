import { useEffect, useState } from 'react';
import { engine, useSyncState } from '../sync/store';
import { loadSession, offlineState, SESSION_EVENT, type OfflineState } from './session';
import { formatLocalizedDuration, useLocale } from './locale-context';

/** B3 · The offline window, re-read every minute and whenever the session changes. */
export function useOfflineState(): OfflineState {
  const [st, setSt] = useState(() => offlineState(loadSession()));
  useEffect(() => {
    const update = () => setSt(offlineState(loadSession()));
    const t = setInterval(update, 60_000);
    window.addEventListener(SESSION_EVENT, update);
    return () => { clearInterval(t); window.removeEventListener(SESSION_EVENT, update); };
  }, []);
  return st;
}

/**
 * B3 · Says, before it matters, how long this computer may stay offline; and once that has run
 * out, why nothing new can be saved and what to do. Silent while online and inside the window.
 */
export function OfflineBanner() {
  const { t, tPlural, formatNumber, locale } = useLocale();
  const st = useOfflineState();
  const sync = useSyncState();
  const [trying, setTrying] = useState(false);

  if (st.expired) {
    return (
      <div className="note warn" role="alert">
        <strong>{t('web.offline.expiredTitle')}</strong>{' '}
        {t('web.offline.expiredBody', { days: formatNumber(st.days) })} {sync.pending > 0 ? `${tPlural('web.offline.unsynced', sync.pending)} ` : ''}
        {t('web.offline.clears')}{' '}
        <button className="btn" disabled={trying} onClick={async () => {
          setTrying(true);
          await engine?.sync().catch(() => undefined);
          setTrying(false);
        }}>{trying ? t('web.offline.trying') : t('web.offline.tryNow')}</button>
      </div>
    );
  }
  if (st.warn && sync.status !== 'idle' && sync.status !== 'syncing') {
    return (
      <div className="note" role="status">
        {t('web.offline.warning', { time: formatLocalizedDuration(locale, st.msLeft) })}
      </div>
    );
  }
  return null;
}
