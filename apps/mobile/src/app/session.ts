import * as SecureStore from 'expo-secure-store';
import 'react-native-get-random-values';
import type { Role } from '@simplecrm/shared';

// Android emulator reaches the host at 10.0.2.2
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const KEY = 'session';
const DEVICE_KEY = 'deviceId';

export interface Sess {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  user: { id: string; name: string; email: string; role: Role; tenantId: string };
}

export async function deviceId(): Promise<string> {
  let id = await SecureStore.getItemAsync(DEVICE_KEY);
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    id = `mobile-${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    await SecureStore.setItemAsync(DEVICE_KEY, id);
  }
  return id;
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
  if (!raw) return null;
  const session = JSON.parse(raw) as Partial<Sess>;
  if (session.deviceId) return session as Sess;
  const migrated = { ...session, deviceId: await deviceId() } as Sess;
  await writeSession(migrated);
  return migrated;
};
export const writeSession = (s: Sess) => SecureStore.setItemAsync(KEY, JSON.stringify(s));
export const clearSession = () => SecureStore.deleteItemAsync(KEY);

// C2/C3: refresh-token rotation and app lock, matching apps/web/src/app/session.ts (getToken).
export const accessTokenOf = (s: Sess) => s.accessToken;
