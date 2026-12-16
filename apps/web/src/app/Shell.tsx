import { Suspense, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { can, type TranslationKey } from '@simplecrm/shared';
import { AddLead } from '../features/leads/AddLead';
import { AddTask } from '../features/tasks/AddTask';
import { LeadDrawer } from '../features/pipeline/LeadDrawer';
import { syncNow } from '../sync/store';
import { SyncCenter } from '../sync/SyncCenter';
import { CommandPalette, type Command } from './CommandPalette';
import { useOpenLead, useSearchQuery } from './navigation';
import { ROUTES } from './routes';
import { useSession } from './session-context';
import { OfflineBanner } from './OfflineBanner';
import { ThemeSelector } from './ThemeSelector';
import { LanguageSelector, useLocale } from './locale-context';

/**
 * B2 · App shell: role-aware nav, search, sync status, modals and the command palette.
 * Composition only — screens live in `features/*` and are reached through ROUTES.
 */
export function Shell({ onLogout }: { onLogout: () => void }) {
  const { t } = useLocale();
  const session = useSession();
  const role = session.user.role;
  const nav = useMemo(() => ROUTES.filter((r) => can(role, r.perm)), [role]);
  const [q, setQ] = useSearchQuery();
  const [openLeadId, openLead] = useOpenLead();
  const [modal, setModal] = useState<'lead' | 'task' | null>(null);
  const [palette, setPalette] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(() => {
    try { const saved = localStorage.getItem('dailydost.theme'); return saved === 'dark' || saved === 'system' ? saved : 'light'; } catch { return 'light'; }
  });

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme; };
    apply(); media.addEventListener('change', apply);
    try { localStorage.setItem('dailydost.theme', theme); } catch { /* storage may be disabled */ }
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const actions: Command[] = [
    { id: 'sync', label: t('web.shell.syncNow'), hint: t('web.shell.action'), run: () => void syncNow().catch(() => undefined) },
    ...(can(role, 'lead:create') ? [{ id: 'add-lead', label: t('web.shell.addLead'), hint: t('web.shell.action'), run: () => setModal('lead') }] : []),
    ...(can(role, 'task:create') ? [{ id: 'add-task', label: t('web.shell.newTask'), hint: t('web.shell.action'), run: () => setModal('task') }] : []),
    { id: 'logout', label: t('web.shell.signOut'), hint: t('web.shell.action'), run: onLogout },
  ];

  return (
    <div className="app">
      <a className="skip" href="#main">{t('web.shell.skip')}</a>
      <aside className="sidebar">
        <div className="logo"><span>●</span> SimpleCRM</div>
        <nav className="nav" aria-label={t('web.shell.mainNavigation')}>
          {nav.map((r) => <NavLink key={r.path} to={r.path} end={r.path === '/'}>{routeLabel(r.path, t)}</NavLink>)}
        </nav>
        <div className="small">
          <div className="theme-picker"><span>{t('web.shell.appearance')}</span><ThemeSelector value={theme} onChange={setTheme} /></div>
          <LanguageSelector />
          <div className="who">{session.user.name}<br />{role.replace('_', ' ')}</div>
          <button className="btn" style={{ width: '100%' }} onClick={onLogout}>{t('web.shell.signOut')}</button>
        </div>
      </aside>

      <main className="main" id="main">
        <header className="top">
          <input className="search" placeholder={t('web.shell.searchPerson')} value={q}
            onChange={(e) => setQ(e.target.value)} aria-label={t('web.shell.searchPerson')} />
          <div className="top-actions">
            <SyncCenter />
            <button className="btn" onClick={() => setPalette(true)} aria-keyshortcuts="Meta+K Control+K">{t('web.shell.searchCommand')}</button>
            <button className="btn" onClick={() => void syncNow().catch(() => undefined)}>{t('web.shell.syncNow')}</button>
            {can(role, 'task:create') && <button className="btn" onClick={() => setModal('task')}>{t('web.shell.newTask')}</button>}
            {can(role, 'lead:create') && <button className="btn primary" onClick={() => setModal('lead')}>{t('web.shell.addLead')}</button>}
          </div>
        </header>

        <OfflineBanner />
        <Suspense fallback={<div className="empty">{t('web.shell.loading')}</div>}>
          <Routes>
            {nav.map((r) => <Route key={r.path} path={r.path} element={<r.Component />} />)}
            <Route path="*" element={<Navigate to={nav[0]?.path ?? '/'} replace />} />
          </Routes>
        </Suspense>
      </main>

      <nav className="tabbar" aria-label={t('web.shell.mainNavigation')}>
        {nav.slice(0, 4).map((r) => <NavLink key={r.path} to={r.path} end={r.path === '/'} onClick={() => setMoreOpen(false)}>{routeShort(r.path, t)}</NavLink>)}
        {nav.length > 4 && <button className={moreOpen ? 'active' : ''} aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>{t('web.shell.more')}</button>}
      </nav>
      {moreOpen && <div className="mobile-more" aria-label={t('web.shell.moreSections')}>
        {nav.slice(4).map((r) => <NavLink key={r.path} to={r.path} onClick={() => setMoreOpen(false)}>{routeLabel(r.path, t)}</NavLink>)}
        <div className="theme-picker"><span>{t('web.shell.appearance')}</span><ThemeSelector value={theme} onChange={setTheme} /></div>
        <LanguageSelector />
        <button className="btn" onClick={onLogout}>{t('web.shell.signOut')}</button>
      </div>}

      {openLeadId && <LeadDrawer id={openLeadId} role={role} userId={session.user.id} onClose={() => openLead(null)} />}
      {modal === 'lead' && <AddLead owner={session.user.id} onClose={() => setModal(null)} />}
      {modal === 'task' && <AddTask assignee={session.user.id} onClose={() => setModal(null)} />}
      {palette && <CommandPalette routes={nav} actions={actions} onClose={() => setPalette(false)} />}
    </div>
  );
}

function routeLabel(path: string, t: ReturnType<typeof useLocale>['t']) {
  const keys: Record<string, TranslationKey> = {
    '/': 'web.home.todayNav', '/leads': 'web.home.leadsNav', '/pipeline': 'web.home.pipelineNav',
    '/tasks': 'web.home.tasksNav', '/marketing': 'web.home.marketingNav',
  };
  return keys[path] ? t(keys[path]) : path;
}
function routeShort(path: string, t: ReturnType<typeof useLocale>['t']) { return routeLabel(path, t); }
