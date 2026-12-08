import { useOpenLead } from '../../app/navigation';
import { money, initial } from '../../ui/format';
import { useVisibleLeads } from './useVisibleLeads';

/** M4b · Lead list. */
export function LeadList() {
  const [, openLead] = useOpenLead();
  const leads = useVisibleLeads();
  return (
    <section>
      <h1>Leads</h1>
      <div className="sub">People who may become customers.</div>
      <div className="panel">
        <div className="leads">
          {leads.map((l) => (
            <button className="lead" key={l.id} onClick={() => openLead(l.id)}>
              <div className="person">
                <div className="avatar" aria-hidden="true">{initial(l.name)}</div>
                <div className="lead-main"><strong>{l.name}</strong><span>{l.company} · {l.interest}</span></div>
              </div>
              <div className="actions">
                <span className="pill">{money(l.valueMinor, l.currency)}</span>
                <span className={`pill ${l.temp === 'Hot' ? 'hot' : ''}`}>{l.temp}</span>
                <span className="pill">{l.stage}</span>
              </div>
            </button>))}
          {!leads.length && <div className="empty">No leads found.</div>}
        </div>
      </div>
    </section>
  );
}
