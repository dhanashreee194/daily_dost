import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Cross-feature UI state lives in the URL, not in a parent component. That is what keeps
 * `features/*` from importing each other: the lead list asks to open a lead, the shell renders it.
 */
export function useOpenLead(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback((id: string | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id) next.set('lead', id); else next.delete('lead');
      return next;
    }, { replace: !id });
  }, [setParams]);
  return [params.get('lead'), set];
}

/** The shell's search box. Features read it; only the shell writes it. */
export function useSearchQuery(): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback((v: string) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set('q', v); else next.delete('q');
      return next;
    }, { replace: true });
  }, [setParams]);
  return [params.get('q') ?? '', set];
}
