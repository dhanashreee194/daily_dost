import type { Lead, Task } from '../../app/types';
import { useSession } from '../../app/session-context';
import { can } from '@simplecrm/shared';
import { engine, useRows } from '../../sync/store';
import { useLocale } from '../../app/locale-context';

/** M5 · Task list. */
export function TaskList() {
  const { t, formatDateTime } = useLocale();
  const role = useSession().user.role;
  const canEdit = can(role, 'task:update');
  const tasks = useRows<Task>('tasks');
  const leads = useRows<Lead>('leads');
  const sorted = [...tasks].sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));

  return (
    <section>
      <h1>{t('web.tasks.title')}</h1>
      <div className="sub">{t('web.tasks.intro')}</div>
      <div className="panel">
        {sorted.map((task) => (
          <div className="row" key={task.id}>
            <div className="person">
              <input type="checkbox" disabled={!canEdit} checked={task.status === 'done'}
                onChange={() => void engine!.mutate('tasks', task.id, { status: task.status === 'done' ? 'open' : 'done' })}
                aria-label={t('web.tasks.complete', { title: task.title })} />
              <div>
                <b style={task.status === 'done' ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{task.title}</b>
                <small>{leads.find((l) => l.id === task.leadId)?.company ?? ''}</small>
              </div>
            </div>
            <span className="pill">{task.dueAt ? formatDateTime(task.dueAt) : ''}</span>
          </div>))}
        {!sorted.length && <div className="empty">{t('web.tasks.noTasks')}</div>}
      </div>
    </section>
  );
}
