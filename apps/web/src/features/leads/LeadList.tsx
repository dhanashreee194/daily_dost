import { useEffect, useMemo, useState } from 'react';
import { activeFilterCount, applyLeadQuery, can, EMPTY_LEAD_QUERY, LEAD_SORT_KEYS, leadQueryFromParams, TEMPERATURES, type LeadQuery, type TranslationKey } from '@simplecrm/shared';
import { useOpenLead } from '../../app/navigation';
import { api } from '../../app/session';
import { useSession } from '../../app/session-context';
import { useSettings } from '../../app/settings-context';
import type { Lead } from '../../app/types';
import { useRows } from '../../sync/store';
import { initial } from '../../ui/format';
import { VirtualList } from '../../ui/VirtualList';
import { exportLeads, ImportWizard } from './ImportWizard';
import { useLeadQuery, useSavedViews } from './useLeadQuery';
import { useLocale } from '../../app/locale-context';

const ROW = 76;
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const temperatureKey: Record<(typeof TEMPERATURES)[number], TranslationKey> = { Hot: 'web.leadList.hot', Warm: 'web.leadList.warm', Cold: 'web.leadList.cold' };

/** Owners to filter by: yourself always; everyone by name if you can manage users. */
function useOwners() {
  const { user } = useSession();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!can(user.role, 'user:manage')) return;
    api<{ id: string; name: string }[]>('/v1/admin/users').then(setPeople).catch(() => undefined);
  }, [user.role]);
  return people.filter((p) => p.id !== user.id);
}

/**
 * B5 · Lead list. Search (the shell's box), filters, sort and saved views, all over the device's
 * own copy of the leads, so it works offline and answers instantly. The query lives in the URL,
 * so it survives a reload. Rows are virtualised: only the ones in view are rendered.
 */
export function LeadList() {
  const { t, tPlural, formatNumber, formatCurrency } = useLocale();
  const [, openLead] = useOpenLead();
  const { user } = useSession();
  const settings = useSettings();
  const leads = useRows<Lead>('leads');
  const [query, setQuery] = useLeadQuery();
  const views = useSavedViews();
  const owners = useOwners();
  const [naming, setNaming] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const shown = useMemo(() => applyLeadQuery(leads, query, user.id, settings.stages), [leads, query, user.id, settings.stages]);
  const total = useMemo(() => leads.filter((l) => !l.deletedAt).length, [leads]);
  const knownTags = useMemo(() => [...new Set([...settings.tags, ...leads.flatMap((l) => l.tags ?? [])])].sort(), [settings.tags, leads]);
  const set = (patch: Partial<LeadQuery>) => setQuery({ ...query, ...patch });
  const n = activeFilterCount(query);

  return (
    <section>
      <div className="page-head">
        <h1>{t('web.leadList.title')}</h1>
        <div className="actions">
          {can(user.role, 'lead:create') && <button className="btn" onClick={() => setImporting(true)}>{t('web.leadList.import')}</button>}
          {can(user.role, 'export:read') && (
            <button className="btn" onClick={() => exportLeads().then(() => setExportError('')).catch(() => setExportError(t('web.leadList.exportOffline')))}>{t('web.leadList.export')}</button>)}
        </div>
      </div>
      {exportError && <div className="err" role="alert">{exportError}</div>}
      {importing && <ImportWizard onClose={() => setImporting(false)} />}
      <div className="sub">
        {shown.length === total ? tPlural('web.leadList.leadCount', total) : t('web.leadList.filteredCount', { shown: formatNumber(shown.length), total: formatNumber(total) })}
        {query.q && <> {t('web.leadList.matching', { query: query.q })}</>}
      </div>

      <div className="panel filters" role="search" aria-label={t('web.leadList.filter')}>
        <fieldset>
          <legend>{t('web.leadList.stage')}</legend>
          {settings.stages.map((s) => (
            <button key={s} type="button" className={`fchip ${query.stages.includes(s) ? 'on' : ''}`} aria-pressed={query.stages.includes(s)}
              onClick={() => set({ stages: toggle(query.stages, s) })}>{s}</button>))}
        </fieldset>
        <fieldset>
          <legend>{t('web.leadList.temperature')}</legend>
          {TEMPERATURES.map((temp) => (
            <button key={temp} type="button" className={`fchip ${query.temps.includes(temp) ? 'on' : ''}`} aria-pressed={query.temps.includes(temp)}
              onClick={() => set({ temps: toggle(query.temps, temp) })}>{t(temperatureKey[temp])}</button>))}
        </fieldset>
        <fieldset>
          <legend>{t('web.leadList.source')}</legend>
          {settings.sources.map((s) => (
            <button key={s} type="button" className={`fchip ${query.sources.includes(s) ? 'on' : ''}`} aria-pressed={query.sources.includes(s)}
              onClick={() => set({ sources: toggle(query.sources, s) })}>{s}</button>))}
        </fieldset>

        <div className="frow">
          <label>{t('web.leadList.tag')}
            <select value="" onChange={(e) => e.target.value && set({ tags: [...query.tags, e.target.value] })}>
              <option value="">{t('web.leadList.addTag')}</option>
              {knownTags.filter((t) => !query.tags.includes(t)).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          {query.tags.map((tag) => (
            <button key={tag} type="button" className="fchip on" aria-label={t('web.leadList.removeTag', { tag })} onClick={() => set({ tags: query.tags.filter((x) => x !== tag) })}>#{tag} ✕</button>))}

          <label>{t('web.leadList.owner')}
            <select value={query.owner} onChange={(e) => set({ owner: e.target.value })}>
              <option value="any">{t('web.leadList.anyoneVisible')}</option>
              <option value="me">{t('web.leadList.me')}</option>
              {owners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>

          <label>
            <select aria-label={t('web.leadList.dateFilter')} value={query.dateField} onChange={(e) => set({ dateField: e.target.value as LeadQuery['dateField'] })}>
              <option value="created">{t('web.leadList.added')}</option>
              <option value="updated">{t('web.leadList.changed')}</option>
            </select>
            {' '}{t('web.leadList.from')} <input type="date" value={query.from} max={query.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          </label>
          <label>{t('web.leadList.to')} <input type="date" value={query.to} min={query.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>

          <label>{t('web.leadList.sort')}
            <select value={query.sort} onChange={(e) => set({ sort: e.target.value as LeadQuery['sort'] })}>
              {LEAD_SORT_KEYS.map((k) => <option key={k} value={k}>{t(({ updated: 'web.leadList.lastChanged', created: 'web.leadList.dateAdded', name: 'web.leadList.name', value: 'web.leadList.value', stage: 'web.leadList.stage', temp: 'web.leadList.temperature' } as const)[k])}</option>)}
            </select>
          </label>
          <button type="button" className="btn" aria-label={query.dir === 'asc' ? t('web.leadList.ascending') : t('web.leadList.descending')}
            onClick={() => set({ dir: query.dir === 'asc' ? 'desc' : 'asc' })}>{query.dir === 'asc' ? '↑' : '↓'}</button>

          {n > 0 && <button type="button" className="btn ghost" onClick={() => setQuery({ ...EMPTY_LEAD_QUERY, q: query.q, sort: query.sort, dir: query.dir })}>{tPlural('web.leadList.clearFilters', n)}</button>}
        </div>

        <div className="frow">
          <label>{t('web.leadList.view')}
            <select value="" onChange={(e) => {
              const v = views.views.find((x) => x.name === e.target.value);
              if (v) setQuery(leadQueryFromParams(new URLSearchParams(v.params)));
            }}>
              <option value="">{views.views.length ? t('web.leadList.openSavedView') : t('web.leadList.noSavedViews')}</option>
              {views.views.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
            </select>
          </label>
          {naming === null
            ? <button type="button" className="btn" onClick={() => setNaming('')}>{t('web.leadList.saveThisView')}</button>
            : (
              <form className="frow" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) { views.save(naming.trim(), query); setNaming(null); } }}>
                <input autoFocus aria-label={t('web.leadList.viewName')} placeholder={t('web.leadList.viewNamePlaceholder')} maxLength={60} value={naming} onChange={(e) => setNaming(e.target.value)} />
                <button className="btn primary" disabled={!naming.trim()}>{t('web.leadList.saveThisView')}</button>
                <button type="button" className="btn" onClick={() => setNaming(null)}>{t('web.tasks.cancel')}</button>
              </form>)}
          {views.views.length > 0 && (
            <details>
              <summary>{t('web.leadList.manageViews')}</summary>
              {views.views.map((v) => (
                <div key={v.name}>{v.name} <button type="button" className="btn" aria-label={t('web.leadList.deleteView', { name: v.name })} onClick={() => views.remove(v.name)}>{t('web.leadList.delete')}</button></div>))}
            </details>)}
        </div>
      </div>

      <div className="panel">
        {shown.length
          ? (
            <VirtualList items={shown} rowHeight={ROW} keyOf={(l) => l.id} label={t('web.leadList.title')} render={(l) => (
              <button className="lead" onClick={() => openLead(l.id)}>
                <div className="person">
                  <div className="avatar" aria-hidden="true">{initial(l.name)}</div>
                  <div className="lead-main">
                    <strong>{l.name}</strong>
                    <span>{[l.company, l.interest].filter(Boolean).join(' · ')}{(l.tags ?? []).length ? `  #${l.tags!.join(' #')}` : ''}</span>
                  </div>
                </div>
                <div className="actions">
                  <span className="pill">{formatCurrency((l.valueMinor ?? 0) / 100, l.currency)}</span>
                  <span className={`pill ${l.temp === 'Hot' ? 'hot' : ''}`}>{t(temperatureKey[l.temp as (typeof TEMPERATURES)[number]])}</span>
                  <span className="pill">{l.stage}</span>
                </div>
              </button>)} />)
          : <div className="empty">{total ? t('web.leadList.noMatches') : t('web.leadList.noLeads')}</div>}
      </div>
    </section>
  );
}
