import { useState } from 'react';
import type { SyncStatus } from '@simplecrm/sync';
import { dismissRejected, retryRejected, useRejections, useSyncState } from './store';
import { ConflictInbox } from './ConflictInbox';
import { useLocale } from '../app/locale-context';

const STATUS_LABEL: Record<SyncStatus, string> = {
  idle: 'Up to date',
  syncing: 'Syncing…',
  offline: 'Offline',
  error: 'Sync problem',
  upgrade: 'Update required',
  wiped: 'Local data cleared',
};

const REJECTION_REASON: Record<string, string> = {
  forbidden: 'Your account is not allowed to make this change.',
  invalid: 'The server rejected this change because its data is invalid.',
  clock: 'This change has an invalid or out-of-date clock.',
  unknown_entity: 'This change uses data the server does not recognize.',
  scope: 'You no longer have access to the record.',
  offline_expired: "This change was not saved because this computer's offline window expired. Connect before making it again.",
};

export function syncStatusLabel(status: SyncStatus): string {
  return STATUS_LABEL[status];
}

function reasonText(reason: string): string {
  return REJECTION_REASON[reason] ?? `The server rejected this change (${reason}).`;
}

export function SyncCenter() {
  const { t, tPlural, formatDateTime } = useLocale();
  const sync = useSyncState();
  const records = useRejections();
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const active = records.filter((record) => ['open', 'retrying', 'uncertain'].includes(record.status));
  const history = records.filter((record) => ['retried', 'dismissed'].includes(record.status));

  const runAction = async (id: string, action: () => Promise<unknown>) => {
    setWorkingId(id);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(t('web.sync.actionError'));
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <div className="sync-center">
      <span className="syncbar" title={tPlural('web.sync.pendingTitle', sync.pending)}>
        <span className={`dot ${sync.status}`} />
        <span role="status" aria-live="polite" aria-atomic="true">{t(({ idle: 'web.sync.upToDate', syncing: 'web.sync.syncing', offline: 'web.sync.offline', error: 'web.sync.problem', upgrade: 'web.sync.updateRequired', wiped: 'web.sync.localDataCleared' } as const)[sync.status])}</span>
        {sync.pending > 0 && ` · ${t('web.sync.pending', { count: sync.pending })}`}
      </span>

      {sync.status === 'upgrade' && (
        <p className="note" role="alert">
          {t('web.sync.upgrade')}
          {' '}{t('web.sync.pendingSaved')}
        </p>
      )}
      {sync.progress?.phase === 'initial'
        && sync.progress.state !== 'complete'
        && sync.progress.state !== 'wiped' && (
        <p className="sync-progress" role="status" aria-live="polite">
          {sync.progress.state === 'interrupted'
            ? t('web.sync.initialInterrupted', { rows: sync.progress.rowsProcessed, cursor: sync.progress.cursor })
            : t('web.sync.initialProgress', { rows: sync.progress.rowsProcessed, pages: sync.progress.pagesProcessed, cursor: sync.progress.cursor }) + (sync.progress.resumed ? ` · ${t('web.sync.resumed')}` : '') + (sync.progress.hasMore ? ` · ${t('web.sync.morePages')}` : '')}
        </p>
      )}
      {sync.rejectionRecoveryError && <p className="err" role="alert">{t('web.sync.recoveryError', { message: sync.rejectionRecoveryError })}</p>}

      <details className="sync-section" open={active.length > 0}>
        <summary>{tPlural('web.sync.rejectedTitle', active.length)}</summary>
        {actionError && <p className="err" role="alert">{actionError}</p>}
        {active.length === 0 ? <p>{t('web.sync.noRejected')}</p> : (
          <ul className="sync-list">
            {active.map((record) => {
              const fields = Object.keys(record.mutation.patch ?? {});
              return (
                <li key={record.id}>
                  <p><strong>{record.mutation.entity}</strong>: {t(reasonTranslationKey(record.reason))}</p>
                  <p className="sync-muted">
                    {record.mutation.op === 'delete' ? t('web.sync.delete') : t('web.sync.changeFields', { fields: fields.join(', ') || 'change' })}
                    {' · '}{t('web.sync.savedAt', { date: formatDateTime(record.createdAt) })}
                    {record.status === 'uncertain' && ` · ${t('web.sync.uncertain')}`}
                    {record.status === 'retrying' && ` · ${t('web.sync.retryQueued')}`}
                  </p>
                  <div className="actions">
                    <button
                      className="btn"
                      type="button"
                      disabled={record.status === 'retrying' || workingId === record.id}
                      onClick={() => void runAction(record.id, () => retryRejected(record.id))}
                    >
                      {record.status === 'retrying' || workingId === record.id ? t('web.sync.retrying') : t('web.sync.retrySaved')}
                    </button>
                    <button
                      className="btn"
                      type="button"
                      disabled={record.status === 'retrying' || workingId === record.id}
                      onClick={() => void runAction(record.id, () => dismissRejected(record.id))}
                    >
                      {t('web.sync.dismiss')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {history.length > 0 && (
          <details>
            <summary>{tPlural('web.sync.historyTitle', history.length)}</summary>
            <ul className="sync-list">
              {history.map((record) => (
                <li key={record.id}>
                  <strong>{record.mutation.entity}</strong>: {reasonText(record.reason)}
                  <span className="sync-muted"> · {record.status}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </details>

      <details className="sync-section">
        <summary>{t('web.sync.conflictHistory')}</summary>
        <ConflictInbox />
      </details>
    </div>
  );
}

function reasonTranslationKey(reason: string) {
  const keys = {
    forbidden: 'web.sync.reasonForbidden', invalid: 'web.sync.reasonInvalid', clock: 'web.sync.reasonClock',
    unknown_entity: 'web.sync.reasonEntity', scope: 'web.sync.reasonScope', offline_expired: 'web.sync.reasonExpired',
  } as const;
  return keys[reason as keyof typeof keys] ?? 'web.sync.reasonUnknown';
}
