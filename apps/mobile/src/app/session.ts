import * as SecureStore from 'expo-secure-store';
import type { Role } from '@simplecrm/shared';

// Android emulator reaches the host at 10.0.2.2
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const KEY = 'session';

export interface Sess {
  accessToken: string;
  refreshToken: string;
  user: { id: string; name: string; email: string; role: Role; tenantId: string };
}

export async function post(path: string, body: unknown) {
  const r = await fetch(BASE + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'Invalid credentials' : 'Request failed');
  return r.json();
}

export const readSession = async (): Promise<Sess | null> => {
  const raw = await SecureStore.getItemAsync(KEY);
  return raw ? (JSON.parse(raw) as Sess) : null;
};
export const writeSession = (s: Sess) => SecureStore.setItemAsync(KEY, JSON.stringify(s));
export const clearSession = () => SecureStore.deleteItemAsync(KEY);

// C2/C3: refresh-token rotation and app lock, matching apps/web/src/app/session.ts (getToken).
export const accessTokenOf = (s: Sess) => s.accessToken;
