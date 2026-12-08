import { createContext, useContext } from 'react';
import type { Session } from './session';

/** The signed-in session, provided once by App and read by any feature. Never null below the gate. */
const Ctx = createContext<Session | null>(null);

export const SessionProvider = Ctx.Provider;

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession() used outside the authenticated shell');
  return s;
}
