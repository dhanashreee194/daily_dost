import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_TENANT_SETTINGS, openStages, type TenantSettings } from '@simplecrm/shared';
import { api } from './session';

/**
 * A16 · The workspace's own configuration: stages, currency, tags, working hours.
 *
 * Offline-first like everything else here. Three layers, in order: the last copy this device
 * saw (localStorage), then the server's, then the built-in defaults — so a cold start on a plane
 * renders the pipeline the user remembers rather than an empty board or a spinner.
 */
const KEY = 'simplecrm.settings';
const Ctx = createContext<TenantSettings>(DEFAULT_TENANT_SETTINGS);

const cached = (): TenantSettings => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_TENANT_SETTINGS, ...(JSON.parse(raw) as TenantSettings) } : DEFAULT_TENANT_SETTINGS;
  } catch { return DEFAULT_TENANT_SETTINGS; }
};

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<TenantSettings>(cached);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const next = await api<TenantSettings>('/v1/tenant/settings');
        if (!live) return;
        localStorage.setItem(KEY, JSON.stringify(next));
        setSettings({ ...DEFAULT_TENANT_SETTINGS, ...next });
      } catch { /* offline: the cached copy stands */ }
    };
    void load();
    // Stages change rarely and only from the admin screen, so a slow poll is enough to pick up
    // somebody else's change within a working session.
    const t = setInterval(load, 300_000);
    window.addEventListener('online', load);
    return () => { live = false; clearInterval(t); window.removeEventListener('online', load); };
  }, []);

  return <Ctx.Provider value={settings}>{children}</Ctx.Provider>;
}

/** The whole configuration. */
export const useSettings = () => useContext(Ctx);

/** Stages, and the open ones (everything that is neither won nor lost) — the two every board needs. */
export function useStages() {
  const s = useSettings();
  return { stages: s.stages, open: openStages(s), wonStage: s.wonStage, lostStage: s.lostStage };
}

export function clearCachedSettings() { localStorage.removeItem(KEY); }
