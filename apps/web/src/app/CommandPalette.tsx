import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Lead } from './types';
import { useRows } from '../sync/store';
import { useOpenLead } from './navigation';
import type { RouteDef } from './routes';

export interface Command { id: string; label: string; hint: string; run: () => void }

/**
 * B2 · ⌘K / Ctrl+K palette. Lives in the shell so it reaches every screen, and is built from the
 * same permission-filtered route list as the nav — it can never jump to a screen the role cannot open.
 */
export function CommandPalette({ routes, actions, onClose }: { routes: RouteDef[]; actions: Command[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [, openLead] = useOpenLead();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const leads = useRows<Lead>('leads');

  const items: Command[] = useMemo(() => {
    const go: Command[] = routes.map((r) => ({ id: `go:${r.path}`, label: r.label, hint: 'Go to', run: () => navigate(r.path) }));
    const people: Command[] = q.trim()
      ? leads.filter((l) => `${l.name} ${l.company ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 5)
          .map((l) => ({ id: `lead:${l.id}`, label: l.name, hint: l.company ?? 'Lead', run: () => openLead(l.id) }))
      : [];
    const all = [...go, ...actions, ...people];
    const s = q.trim().toLowerCase();
    return s ? all.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(s)) : all;
  }, [routes, actions, leads, q, navigate, openLead]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setI(0); }, [q]);

  const choose = (c?: Command) => { if (!c) return; c.run(); onClose(); };

  return (
    <div className="palette" onClick={onClose}>
      <div className="palettebox" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <input ref={input} value={q} placeholder="Jump to a screen, a person, or an action…" aria-label="Command"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(n + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(n - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); choose(items[i]); }
          }} />
        {items.length === 0 ? <div className="none">Nothing matches “{q}”.</div> : (
          <ul role="listbox" aria-label="Results">
            {items.map((c, n) => (
              <li key={c.id} role="option" aria-selected={n === i}>
                <button aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => choose(c)}>
                  <span>{c.label}</span><span className="hint">{c.hint}</span>
                </button>
              </li>))}
          </ul>)}
      </div>
    </div>
  );
}
