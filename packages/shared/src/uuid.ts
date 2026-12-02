/** UUIDv7 (time-ordered). Needs global `crypto.getRandomValues` (RN: import 'react-native-get-random-values'). */
export function uuidv7(): string {
  const b = new Uint8Array(10);
  crypto.getRandomValues(b);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const ts = Date.now().toString(16).padStart(12, '0');
  const variant = (8 + (parseInt(h[3], 16) & 3)).toString(16);
  return `${ts.slice(0, 8)}-${ts.slice(8)}-7${h.slice(0, 3)}-${variant}${h.slice(4, 7)}-${h.slice(7, 19)}`;
}
