import { useMemo } from 'react';
import { DEFAULT_STAGES, can } from '@simplecrm/shared';
import { useOpenLead, useSearchQuery } from '../../app/navigation';
import { useSession } from '../../app/session-context';
import type { Lead } from '../../app/types';
import { engine, useRows } from '../../sync/store';
import { money } from '../../ui/format';

/**
 * M4c · Pipeline board. Stages still come from the hard-coded DEFAULT_STAGES enum;
 * A16 makes them per-tenant and B7 replaces the <select> with drag-and-drop.
 */
export function Pipeline() {
  const role = useSession().user.role;
  const canEdit = can(role, 'lead:update');
  const [, openLead] = useOpenLead();
  const [q] = useSearchQuery();
  const all = useRows<Lead>('leads');
  const leads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? all.filter((l) => `${l.name} ${l.company ?? ''} ${l.interest ?? ''}`.toLowerCase().includes(s)) : all;
  }, [all, q]);

  return (
    <section>
      <h1>Pipeline</h1>
      <div className="sub">See where your opportunities are.</div>
      <div className="board">
        {DEFAULT_STAGES.map((s) => {
          const items = leads.filter((l) => l.stage === s);
          return (
            <div className="col" key={s}>
              <h3>{s}<span>{money(items.reduce((n, l) => n + l.valueMinor, 0))}</span></h3>
              {items.map((l) => (
                <div className="card" key={l.id} onClick={() => openLead(l.id)} role="button" tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && openLead(l.id)}>
                  <b>{l.name}</b><small>{l.company}</small>
                  {canEdit && (
                    <select aria-label={`Move ${l.name} to stage`} value={l.stage} onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void engine!.mutate('leads', l.id,
                        e.target.value === 'Lost' ? { stage: 'Lost', lostReason: 'Not specified' } : { stage: e.target.value })}>
                      {DEFAULT_STAGES.map((x) => <option key={x}>{x}</option>)}
                    </select>)}
                </div>))}
            </div>);
        })}
      </div>
    </section>
  );
}
