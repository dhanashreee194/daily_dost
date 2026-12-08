/** B1 · Shared formatters. Features never build their own Intl instances. */
export const money = (minor: number, cur = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format((minor || 0) / 100);

export const dateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'No date';

export const initial = (name: string) => (name?.trim()?.[0] ?? '?').toUpperCase();
