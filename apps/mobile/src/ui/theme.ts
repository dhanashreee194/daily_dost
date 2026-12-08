/** B1 (mobile) · The same token set as the web app, as plain values React Native can use. */
export const t = {
  bg: '#f6f7f5', surface: '#fff', surface2: '#f1f3f0',
  ink: '#1b2328', muted: '#5c6670', onBrand: '#fff',
  line: '#dfe3dd', brand: '#2f6f5e', brandInk: '#245a4b', brandSoft: '#e6f1ed',
  danger: '#b8403f', warn: '#8a5a00', warnSoft: '#fdf1dc', ok: '#2f6f5e',
  hot: '#b8403f', hotSoft: '#fbe9e8',
  scrim: 'rgba(0,0,0,0.4)', // behind a sheet, matching the web app's modal backdrop
  r: { sm: 8, md: 10, lg: 12, pill: 999 },
  s: { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24 },
  text: { xs: 12, sm: 13, md: 15, lg: 18, xl: 22, xxl: 26 },
} as const;

/** Shapes used on more than one screen. Anything used once stays in its own screen. */
export const card = {
  backgroundColor: t.surface, padding: t.s[4], borderRadius: t.r.lg,
  marginBottom: t.s[2], borderWidth: 1, borderColor: t.line,
} as const;

export const h1 = { fontSize: t.text.xl, fontWeight: '800' as const, color: t.ink };
export const sub = { color: t.muted, marginBottom: t.s[3], fontSize: t.text.md };
