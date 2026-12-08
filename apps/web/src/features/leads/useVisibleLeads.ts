import { useMemo } from 'react';
import { useSearchQuery } from '../../app/navigation';
import type { Lead } from '../../app/types';
import { useRows } from '../../sync/store';

/**
 * Leads matching the shell's search box. In-memory for now; B5 replaces this with an indexed,
 * paginated query once A30 lands cursor pagination on the server.
 */
export function useVisibleLeads(): Lead[] {
  const [q] = useSearchQuery();
  const leads = useRows<Lead>('leads');
  return useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return leads;
    return leads.filter((l) => `${l.name} ${l.company ?? ''} ${l.interest ?? ''}`.toLowerCase().includes(s));
  }, [leads, q]);
}
