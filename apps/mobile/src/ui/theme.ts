import * as SecureStore from 'expo-secure-store';
import { Appearance } from 'react-native';

/** B1 (mobile) · Native equivalents of the shared Daily Dost design tokens. */
const light = {
  bg: '#F4F0EB', surface: '#FFFFFF', surface2: '#EEE5D4',
  ink: '#251B22', muted: '#78716C', onBrand: '#FFFFFF',
  line: '#E7E5E4', brand: '#562C4D', brandInk: '#562C4D', brandSoft: '#F4E8EF',
  danger: '#B91C1C', dangerSoft: '#FCE8E8', warn: '#B45309', warnSoft: '#FFF2DF', ok: '#15803D',
  hot: '#9F4B31', hotSoft: '#FBE8DF', peach: '#F2B092',
  scrim: 'rgba(0,0,0,0.4)', // behind a sheet, matching the web app's modal backdrop
  r: { sm: 8, md: 10, lg: 12, pill: 999 },
  s: { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24 },
  text: { xs: 12, sm: 13, md: 15, lg: 18, xl: 22, xxl: 26 },
};

const dark = { ...light, bg: '#1C151B', surface: '#2A2029', surface2: '#382B36', ink: '#F7F0F4', muted: '#C0B2BC', onBrand: '#FFFFFF', line: '#493A46', brand: '#693F60', brandInk: '#F0C4D9', brandSoft: '#463343', danger: '#FCA5A5', dangerSoft: '#512D35', warn: '#FBBF75', warnSoft: '#4A352A', ok: '#86D6A0', hot: '#F2B092', hotSoft: '#4A332C' };
export type ThemePreference = 'light' | 'dark' | 'system';
export let t: typeof light = light;
export const card = () => ({
  backgroundColor: t.surface, padding: t.s[4], borderRadius: t.r.lg,
  marginBottom: t.s[2], borderWidth: 1, borderColor: t.line,
});
export const h1 = () => ({ fontSize: t.text.xl, fontWeight: '600' as const, fontFamily: 'Georgia', color: t.ink });
export const sub = () => ({ color: t.muted, marginBottom: t.s[3], fontSize: t.text.md });

export async function setThemePreference(preference: ThemePreference) {
  t = preference === 'dark' || (preference === 'system' && Appearance.getColorScheme() === 'dark') ? dark : light;
  try { await SecureStore.setItemAsync('dailydost.theme', preference); } catch { /* device storage unavailable */ }
}
export async function loadThemePreference() {
  let preference: ThemePreference = 'light';
  try { const saved = await SecureStore.getItemAsync('dailydost.theme'); if (saved === 'dark' || saved === 'system') preference = saved; } catch { /* use light default */ }
  await setThemePreference(preference);
  return preference;
}
