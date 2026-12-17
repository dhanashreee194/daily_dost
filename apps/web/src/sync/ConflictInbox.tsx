import { useCallback, useEffect, useState } from 'react';
import { fetchConflicts, formatConflictValue, type ConflictRecord } from './conflicts';
import { useLocale } from '../app/locale-context';

export function ConflictInbox() {
  const { t, formatDateTime } = useLocale();
  const [items, setItems] = useState<ConflictRecord[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextCursor?: string, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const page = await fetchConflicts(nextCursor);
      setItems((current) => append
        ? [...current, ...page.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : page.items);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (reason) {
      setError(t('web.conflict.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section aria-labelledby="conflict-heading">
      <h3 id="conflict-heading">{t('web.conflict.title')}</h3>
      {loading && <p role="status">{t('web.conflict.loading')}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {!loading && !error && items.length === 0 && <p>{t('web.conflict.empty')}</p>}
      <ul className="sync-list">
        {items.map((item) => (
          <li key={item.id}>
            <p>
              {t('web.conflict.concurrent', { entity: item.entity, field: item.field, date: formatDateTime(item.timestamp) })}
            </p>
            <details>
              <summary>{t('web.conflict.viewValue')}</summary>
              <pre>{formatConflictValue(item.losingValue)}</pre>
            </details>
          </li>
        ))}
      </ul>
      {hasMore && cursor && (
        <button className="btn" type="button" disabled={loading} onClick={() => void load(cursor, true)}>
          {t('web.conflict.loadMore')}
        </button>
      )}
      {error && (
        <button className="btn" type="button" disabled={loading} onClick={() => void load()}>
          {t('web.conflict.retry')}
        </button>
      )}
    </section>
  );
}
