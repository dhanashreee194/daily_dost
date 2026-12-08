import { createContext, useContext } from 'react';
import type { Sess } from './session';

const Ctx = createContext<Sess | null>(null);
export const SessionProvider = Ctx.Provider;

export function useSession(): Sess {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession() used outside the authenticated app');
  return s;
}
