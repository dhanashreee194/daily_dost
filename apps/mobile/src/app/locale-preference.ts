import { resolveLocale, type Locale } from '@simplecrm/shared';

export interface LocaleStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
}

export const LOCALE_STORAGE_KEY = 'daily-dost.locale';

export async function restoreLocale(storage: LocaleStorage): Promise<Locale> {
  const stored = await storage.getItemAsync(LOCALE_STORAGE_KEY);
  const locale = resolveLocale(stored, 'en');
  if (stored !== locale) await storage.setItemAsync(LOCALE_STORAGE_KEY, locale);
  return locale;
}

export async function persistLocale(storage: LocaleStorage, locale: Locale): Promise<Locale> {
  await storage.setItemAsync(LOCALE_STORAGE_KEY, locale);
  return locale;
}
