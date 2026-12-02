import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_STAGES, OPEN_STAGES, can, leadScore, type Permission } from '@simplecrm/shared';
import { loadSession, login, logout, type Session } from './api';
import { engine, rejections, startEngine, useRows, useSyncState, wipeLocal } from './store';
import { LeadDrawer } from './LeadDrawer';
import { Marketing } from './Marketing';
import { money, type Lead, type Task } from './types';

type Page = 'today' | 'leads' | 'pipeline' | 'tasks' | 'marketing';
const NAV: { id: Page; label: string; perm: Permission }[] = [
  { id: 'today', label: 'Today', perm: 'report:read' },
  { id: 'leads', label: 'Leads', perm: 'lead:read' },
  { id: 'pipeline', label: 'Pipeline', perm: 'lead:read' },
  { id: 'tasks', label: 'Tasks', perm: 'task:read' },
  { id: 'marketing', label: 'Marketing', perm: 'ai:use' },
];

export function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  useEffect(() => { if (session) startEngine(session); }, [session]);
  if (!session) return <Login onDone={setSession} />;
  return <Shell session={session} onLogout={async () => { logout(); await wipeLocal(); setSession(null); }} />;
}

function Login({ onDone }: { onDone: (s: Session) => void }) {
  const [f, setF] = useState({ tenant: 'demo', email: '', password: '' });
  const [err, setErr] = useState('');
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault(); setErr('');
      try { onDone(await login(f.tenant, f.email, f.password)); } catch (x) { setErr((x as Error).message); }
    }}>
      <div className="logo"><span>●</span> SimpleCRM</div>
      <div className="form">
        <div><label htmlFor="t">Workspace</label><input id="t" value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value })} required /></div>
        <div><label htmlFor="e">Email</label><input id="e" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
        <div><label htmlFor="p">Password</label><input id="p" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn primary">Sign in</button>
      </div>
    </form>
  );
}

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const role = session.user.role;
  const nav = NAV.filter((n) => can(role, n.perm));
  const [page, setPage] = useState<Page>('today');
  const [q, setQ] = useState('');
  const [openLead, setOpenLead] = useState<string | null>(null);
  const [modal, setModal] = useState<'lead' | 'task' | null>(null);
  const sync = useSyncState();
  const leads = useRows<Lead>('leads');
  const tasks = useRows<Task>('tasks');
  const filtered = useMemo(() => {
    const s = q.toLowerCase();
    return leads.filter((l) => `${l.name} ${l.company ?? ''} ${l.interest ?? ''}`.toLowerCase().includes(s));
  }, [leads, q]);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo"><span>●</span> SimpleCRM</div>
        <nav className="nav">
          {nav.map((n) => <button key={n.id} className={page === n.id ? 'active' : ''} onClick={() => setPage(n.id)}>{n.label}</button>)}
        </nav>
        <div className="small">
          <div style={{ fontSize: 12, color: '#6b7280', margin: '0 0 8px 4px' }}>{session.user.name}<br />{role.replace('_', ' ')}</div>
          <button className="btn" style={{ width: '100%' }} onClick={onLogout}>Sign out</button>
        </div>
      </aside>
      <main className="main">
        <header className="top">
          <input className="search" placeholder="Search a person or company…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          <div className="top-actions">
            <span className="syncbar" title={`${sync.pending} change(s) waiting to sync`}>
              <span className={`dot ${sync.status}`} />
              {sync.status === 'offline' ? 'Offline' : sync.status === 'syncing' ? 'Syncing…' : sync.status === 'error' ? 'Sync problem' : 'Up to date'}
              {sync.pending > 0 && ` · ${sync.pending} pending`}
            </span>
            <button className="btn" onClick={() => void engine?.sync().catch(() => undefined)}>Sync now</button>
            {can(role, 'task:create') && <button className="btn" onClick={() => setModal('task')}>+ Task</button>}
            {can(role, 'lead:create') && <button className="btn primary" onClick={() => setModal('lead')}>+ Add lead</button>}
          </div>
        </header>

        {rejections.length > 0 && <div className="note" role="status">{rejections.at(-1)}</div>}
        {page === 'today' && <Today leads={leads} tasks={tasks} onOpen={setOpenLead} name={session.user.name} />}
        {page === 'leads' && <LeadList leads={filtered} onOpen={setOpenLead} />}
        {page === 'pipeline' && <Pipeline leads={filtered} onOpen={setOpenLead} canEdit={can(role, 'lead:update')} />}
        {page === 'tasks' && <TaskList tasks={tasks} leads={leads} canEdit={can(role, 'task:update')} />}
        {page === 'marketing' && <Marketing role={role} />}
      </main>

      {openLead && <LeadDrawer id={openLead} role={role} userId={session.user.id} onClose={() => setOpenLead(null)} />}
      {modal === 'lead' && <AddLead owner={session.user.id} onClose={() => setModal(null)} />}
      {modal === 'task' && <AddTask assignee={session.user.id} onClose={() => setModal(null)} />}
    </div>
  );
}

const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

function Today({ leads, tasks, onOpen, name }: { leads: Lead[]; tasks: Task[]; onOpen: (id: string) => void; name: string }) {
  const open = leads.filter((l) => OPEN_STAGES.includes(l.stage as never));
  const due = tasks.filter((t) => t.status === 'open' && t.dueAt && new Date(t.dueAt).getTime() <= endOfToday());
  const potential = open.reduce((n, l) => n + (l.valueMinor || 0), 0);
  const hot = open.map((l) => ({ l, s: leadScore(l) })).sort((a, b) => b.s.score - a.s.score).slice(0, 5);
  return (
    <section>
      <h1>{greeting()}, {name.split(' ')[0]} 👋</h1>
      <div className="sub">Here are the few things worth doing today.</div>
      <div className="stats">
        <div className="stat"><b>{due.length}</b><span>Things to do today</span></div>
        <div className="stat"><b>{open.length}</b><span>Active leads</span></div>
        <div className="stat"><b>{money(potential)}</b><span>Potential sales</span></div>
      </div>
      <div className="layout">
        <div className="panel"><h2>Today</h2>
          {due.map((t) => <div className="row" key={t.id}><b>{t.title}</b><span className="pill today">{new Date(t.dueAt!) < new Date() ? 'Overdue' : 'Today'}</span></div>)}
          {!due.length && <div className="empty">Nothing pending 🎉</div>}
        </div>
        <div className="panel"><h2>Leads needing attention</h2>
          {hot.map(({ l, s }) => (
            <div className="row" key={l.id}>
              <div className="person"><div className="avatar">{l.name[0]}</div><div><b>{l.name}</b><small title={s.reasons.join(', ')}>Score {s.score} · {l.nextAction ?? 'No next action'}</small></div></div>
              <button className="btn ghost" onClick={() => onOpen(l.id)}>Open</button>
            </div>))}
        </div>
      </div>
    </section>
  );
}

function LeadList({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  return (
    <section><h1>Leads</h1><div className="sub">People who may become customers.</div>
      <div className="panel"><div className="leads">
        {leads.map((l) => (
          <div className="lead" key={l.id} onClick={() => onOpen(l.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(l.id)}>
            <div className="person"><div className="avatar">{l.name[0]}</div><div className="lead-main"><strong>{l.name}</strong><span>{l.company} · {l.interest}</span></div></div>
            <div className="actions"><span className="pill">{money(l.valueMinor, l.currency)}</span><span className={`pill ${l.temp === 'Hot' ? 'hot' : ''}`}>{l.temp}</span><span className="pill">{l.stage}</span></div>
          </div>))}
        {!leads.length && <div className="empty">No leads found.</div>}
      </div></div></section>
  );
}

function Pipeline({ leads, onOpen, canEdit }: { leads: Lead[]; onOpen: (id: string) => void; canEdit: boolean }) {
  return (
    <section><h1>Pipeline</h1><div className="sub">See where your opportunities are.</div>
      <div className="board">
        {DEFAULT_STAGES.map((s) => {
          const items = leads.filter((l) => l.stage === s);
          return (
            <div className="col" key={s}>
              <h3>{s}<span>{money(items.reduce((n, l) => n + l.valueMinor, 0))}</span></h3>
              {items.map((l) => (
                <div className="card" key={l.id} onClick={() => onOpen(l.id)}>
                  <b>{l.name}</b><small>{l.company}</small>
                  {canEdit && (
                    <select aria-label="Move to stage" value={l.stage} onClick={(e) => e.stopPropagation()}
                      onChange={(e) => void engine!.mutate('leads', l.id, e.target.value === 'Lost' ? { stage: 'Lost', lostReason: 'Not specified' } : { stage: e.target.value })}>
                      {DEFAULT_STAGES.map((x) => <option key={x}>{x}</option>)}
                    </select>)}
                </div>))}
            </div>);
        })}
      </div></section>
  );
}

function TaskList({ tasks, leads, canEdit }: { tasks: Task[]; leads: Lead[]; canEdit: boolean }) {
  const sorted = [...tasks].sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  return (
    <section><h1>Tasks</h1><div className="sub">Simple list of what needs to get done.</div>
      <div className="panel">
        {sorted.map((t) => (
          <div className="row" key={t.id}>
            <div className="person">
              <input type="checkbox" disabled={!canEdit} checked={t.status === 'done'} onChange={() => void engine!.mutate('tasks', t.id, { status: t.status === 'done' ? 'open' : 'done' })} aria-label={`Complete ${t.title}`} />
              <div><b style={t.status === 'done' ? { textDecoration: 'line-through', color: '#888' } : undefined}>{t.title}</b>
                <small>{leads.find((l) => l.id === t.leadId)?.company ?? ''}</small></div>
            </div>
            <span className="pill">{t.dueAt ? new Date(t.dueAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'No date'}</span>
          </div>))}
        {!sorted.length && <div className="empty">No tasks.</div>}
      </div></section>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return <div className="modal open" onClick={onClose}><div className="modalbox" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}><h2>{title}</h2>{children}</div></div>;
}

function AddLead({ owner, onClose }: { owner: string; onClose: () => void }) {
  const [f, setF] = useState({ name: '', company: '', phone: '', interest: '', value: '' });
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('leads', {
          name: f.name.trim(), company: f.company || null, phone: f.phone || null, interest: f.interest || null,
          stage: 'New', temp: 'Warm', valueMinor: Math.round(Number(f.value || 0) * 100), currency: 'INR',
          tags: [], waOptIn: false, ownerId: owner,
        });
        onClose();
      }}>
        {(['name', 'company', 'phone', 'interest', 'value'] as const).map((k) => (
          <div key={k}><label htmlFor={k}>{k === 'value' ? 'Potential value (₹)' : k[0].toUpperCase() + k.slice(1)}</label>
            <input id={k} required={k === 'name'} inputMode={k === 'value' ? 'numeric' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>))}
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary">Save lead</button></div>
      </form>
    </Modal>
  );
}

function AddTask({ assignee, onClose }: { assignee: string; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  return (
    <Modal title="Add a task" onClose={onClose}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await engine!.create('tasks', { title: title.trim(), dueAt: new Date(due).toISOString(), priority: 'normal', status: 'open', assigneeId: assignee, leadId: null });
        onClose();
      }}>
        <div><label htmlFor="tt">What needs to be done?</label><input id="tt" required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label htmlFor="td">When?</label><input id="td" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></div>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary">Save task</button></div>
      </form>
    </Modal>
  );
}
