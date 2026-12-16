import { leadScore } from '@simplecrm/shared';
import { useOpenLead } from '../../app/navigation';
import { useSession } from '../../app/session-context';
import { useStages } from '../../app/settings-context';
import type { Lead, Task } from '../../app/types';
import { useRows } from '../../sync/store';
import { initial } from '../../ui/format';
import { useLocale } from '../../app/locale-context';

const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };

/** M5 · Home. Counts are derived locally today; A18 replaces them with server-computed figures. */
export function Today() {
  const { t, formatCurrency, formatNumber } = useLocale();
  const name = useSession().user.name;
  const { open: openStageNames } = useStages();
  const [, openLead] = useOpenLead();
  const leads = useRows<Lead>('leads');
  const tasks = useRows<Task>('tasks');

  const open = leads.filter((l) => openStageNames.includes(l.stage));
  const due = tasks.filter((t) => t.status === 'open' && t.dueAt && new Date(t.dueAt).getTime() <= endOfToday());
  const potential = open.reduce((n, l) => n + (l.valueMinor || 0), 0);
  const hot = open.map((l) => ({ l, s: leadScore(l) })).sort((a, b) => b.s.score - a.s.score).slice(0, 5);

  return (
    <section>
      <h1>{t(new Date().getHours() < 12 ? 'web.home.morning' : new Date().getHours() < 17 ? 'web.home.afternoon' : 'web.home.evening')}, {name.split(' ')[0]} 👋</h1>
      <div className="sub">{t('web.home.intro')}</div>
      <div className="stats">
        <div className="stat"><b>{formatNumber(due.length)}</b><span>{t('web.home.thingsToday')}</span></div>
        <div className="stat"><b>{formatNumber(open.length)}</b><span>{t('web.home.activeLeads')}</span></div>
        <div className="stat"><b>{formatCurrency(potential / 100)}</b><span>{t('web.home.potentialSales')}</span></div>
      </div>
      <div className="layout">
        <div className="panel"><h2>{t('web.home.today')}</h2>
          {due.map((task) => (
            <div className="row" key={task.id}>
              <b>{task.title}</b>
              <span className="pill today">{new Date(task.dueAt!) < new Date() ? t('web.home.overdue') : t('web.home.today')}</span>
            </div>))}
          {!due.length && <div className="empty">{t('web.home.nothingPending')}</div>}
        </div>
        <div className="panel"><h2>{t('web.home.attention')}</h2>
          {hot.map(({ l, s }) => (
            <div className="row" key={l.id}>
              <div className="person">
                <div className="avatar" aria-hidden="true">{initial(l.name)}</div>
                <div><b>{l.name}</b><small title={s.reasons.join(', ')}>{t('web.home.score', { score: s.score })} · {l.nextAction ?? t('web.home.noNextAction')}</small></div>
              </div>
              <button className="btn ghost" onClick={() => openLead(l.id)}>{t('web.home.open')}<span className="sr-only"> {l.name}</span></button>
            </div>))}
          {!hot.length && <div className="empty">{t('web.home.noActiveLeads')}</div>}
        </div>
      </div>
    </section>
  );
}
