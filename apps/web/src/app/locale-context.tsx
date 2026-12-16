import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LOCALES, resolveLocale, type Locale, type TranslationKey, type PluralTranslationKey, type InterpolationParams } from '@simplecrm/shared';
import { loadWebTranslator } from './web-translator';

export const WEB_LOCALE_STORAGE_KEY = 'dailydost.locale';
const localeTag = (locale: Locale) => locale === 'en' ? 'en-IN' : `${locale}-IN`;

export function resolveWebLocale(stored: string | null | undefined, browserLocale: string | null | undefined): Locale {
  const savedLanguage = stored?.trim().toLowerCase().split(/[-_]/, 1)[0];
  if (savedLanguage && (LOCALES as readonly string[]).includes(savedLanguage)) return savedLanguage as Locale;
  return resolveLocale(browserLocale, 'en');
}

export function persistWebLocale(locale: Locale, storage: Pick<Storage, 'setItem'>): boolean {
  try {
    storage.setItem(WEB_LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}

export function initialWebLocale(
  readStored: () => string | null,
  browserLocale: string | null | undefined,
): Locale {
  try {
    return resolveWebLocale(readStored(), browserLocale);
  } catch {
    return resolveWebLocale(null, browserLocale);
  }
}

function readBrowserLocale(): Locale {
  return initialWebLocale(
    () => window.localStorage.getItem(WEB_LOCALE_STORAGE_KEY),
    typeof navigator === 'undefined' ? null : navigator.language,
  );
}

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey, params?: InterpolationParams) => string;
  tPlural: (key: PluralTranslationKey, count: number, params?: InterpolationParams) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (value: number, currency?: string, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: string | number | Date, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: string | number | Date) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children, initialLocale }: { children: ReactNode; initialLocale?: Locale }) {
  const [locale, setLocale] = useState<Locale>(initialLocale ?? readBrowserLocale);
  const [loadedTranslator, setLoadedTranslator] = useState<Awaited<ReturnType<typeof loadWebTranslator>> | null>(null);
  const translator = loadedTranslator?.locale === locale ? loadedTranslator : null;

  useEffect(() => {
    let active = true;
    setLoadedTranslator(null);
    void loadWebTranslator(locale)
      .then((loaded) => { if (active) setLoadedTranslator(loaded); })
      .catch(() => { if (active) setLocale('en'); });
    return () => { active = false; };
  }, [locale]);

  useEffect(() => {
    try { persistWebLocale(locale, window.localStorage); } catch { /* storage may be disabled */ }
  }, [locale]);

  const value = useMemo<LocaleContextValue | null>(() => translator ? ({
    locale,
    setLocale,
    t: translator.t,
    tPlural: translator.tPlural,
    formatNumber: (number, options) => formatLocalizedNumber(locale, number, options),
    formatCurrency: (number, currency = 'INR', options = {}) => formatLocalizedCurrency(locale, number, currency, options),
    formatDate: (date, options) => formatLocalizedDate(locale, date, options),
    formatDateTime: (date) => formatLocalizedDate(locale, date, { dateStyle: 'medium', timeStyle: 'short' }),
  }) : null, [locale, translator]);

  return value ? <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider> : <div aria-busy="true" />;
}

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error('useLocale must be used inside LocaleProvider');
  return context;
}

export function LanguageSelector() {
  const { locale, setLocale, t } = useLocale();
  return <LanguageSelectorControl locale={locale} label={t('common.language')} onChange={setLocale} />;
}

export function LanguageSelectorControl({ locale, label, onChange }: { locale: Locale; label: string; onChange: (locale: Locale) => void }) {
  return (
    <label className="language-picker">
      <span className="sr-only">{label}</span>
      <select aria-label={label} value={locale} onChange={(event) => onChange(resolveLocale(event.target.value))}>
        <option value="en">English</option>
        <option value="hi">हिन्दी</option>
        <option value="mr">मराठी</option>
      </select>
    </label>
  );
}

export function aiErrorMessage(code: string, t: (key: TranslationKey, params?: InterpolationParams) => string) {
  const keys: Record<string, TranslationKey> = {
    offline: 'web.ai.offline', ai_not_enabled: 'web.ai.notEnabled', ai_quota_exhausted: 'web.ai.quota',
    ai_disabled: 'web.ai.disabled', ai_unavailable: 'web.ai.unavailable', ai_invalid_output: 'web.ai.invalidOutput',
    forbidden: 'web.ai.forbidden',
  };
  return t(keys[code] ?? 'web.ai.generic');
}

export function formatLocalizedNumber(locale: Locale, value: number, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(localeTag(locale), options).format(value);
}
export function formatLocalizedCurrency(locale: Locale, value: number, currency = 'INR', options: Intl.NumberFormatOptions = {}) {
  return new Intl.NumberFormat(localeTag(locale), { style: 'currency', currency, maximumFractionDigits: 0, ...options }).format(value);
}
export function formatLocalizedDate(locale: Locale, value: string | number | Date, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  return new Intl.DateTimeFormat(localeTag(locale), options).format(typeof value === 'string' ? new Date(value) : value);
}
export function formatLocalizedDuration(locale: Locale, milliseconds: number) {
  const hours = milliseconds / 3_600_000;
  const [value, unit] = hours >= 24 ? [hours / 24, 'day'] : hours >= 1 ? [hours, 'hour'] : [Math.max(1, milliseconds / 60_000), 'minute'];
  return new Intl.NumberFormat(localeTag(locale), { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 0 }).format(Math.ceil(value));
}
