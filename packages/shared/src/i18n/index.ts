import en from './catalogs/en.json';
import hi from './catalogs/hi.json';
import mr from './catalogs/mr.json';
import type webEn from './catalogs/web/en.json';

export const LOCALES = ['en', 'hi', 'mr'] as const;
export type Locale = (typeof LOCALES)[number];

type DeepReadonly<T> = T extends object ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> } : T;
function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value)) deepFreeze(nested);
  }
  return value as DeepReadonly<T>;
}

const catalogs = deepFreeze({ en, hi, mr });
type EnglishCatalog = typeof en & { web: typeof webEn };
type Join<Left extends string, Right extends string> = `${Left}.${Right}`;
type StringKeys<T> = {
  [Key in keyof T & string]: T[Key] extends string
    ? Key
    : T[Key] extends { one: string; other: string }
      ? never
      : T[Key] extends Record<string, unknown>
      ? Join<Key, StringKeys<T[Key]>>
      : never;
}[keyof T & string];
type PluralKeys<T> = {
  [Key in keyof T & string]: T[Key] extends { one: string; other: string }
    ? Key
    : T[Key] extends Record<string, unknown>
      ? Join<Key, PluralKeys<T[Key]>>
      : never;
}[keyof T & string];

export type TranslationKey = StringKeys<EnglishCatalog>;
export type PluralTranslationKey = PluralKeys<EnglishCatalog>;
export type InterpolationParams = Readonly<Record<string, string | number>>;
export type TranslatorCatalogs = Readonly<Partial<Record<Locale, unknown>>>;

const pathValue = (catalog: unknown, key: string): unknown => {
  let value: unknown = catalog;
  for (const segment of key.split('.')) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
};

export function getTranslationMessage(
  locale: Locale,
  fallbackLocale: Locale,
  key: string,
  source: TranslatorCatalogs = catalogs,
): unknown {
  const localized = pathValue(source[locale], key);
  return typeof localized === 'string' || (localized && typeof localized === 'object')
    ? localized
    : pathValue(source[fallbackLocale], key);
}

const interpolate = (message: string, params: InterpolationParams): string =>
  message.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder);

/** Resolve user/device locale tags such as `hi-IN`; unsupported locales use English. */
export function resolveLocale(locale: string | null | undefined, fallback: Locale = 'en'): Locale {
  const language = locale?.trim().toLowerCase().split(/[-_]/, 1)[0];
  return language && LOCALES.includes(language as Locale) ? language as Locale : fallback;
}

export interface TranslatorOptions {
  /** Locale used when a selected catalog entry is absent. Defaults to English. */
  fallbackLocale?: Locale;
  /** Optional preloaded catalogs; web callers can load only the selected locale chunk. */
  catalogs?: TranslatorCatalogs;
}

/** Create a small framework-independent translator for one active locale. */
export function createTranslator(localeName: string | null | undefined, options: TranslatorOptions = {}) {
  const locale = resolveLocale(localeName, options.fallbackLocale ?? 'en');
  const fallbackLocale = options.fallbackLocale ?? 'en';
  const source = options.catalogs ?? catalogs;
  const intlLocale = locale === 'en' ? 'en' : `${locale}-IN`;

  const t = (key: TranslationKey, params: InterpolationParams = {}): string => {
    const found = getTranslationMessage(locale, fallbackLocale, key, source);
    const message = typeof found === 'string' ? found : pathValue(source[fallbackLocale], key);
    return typeof message === 'string' ? interpolate(message, params) : key;
  };

  const tPlural = (
    key: PluralTranslationKey,
    count: number,
    params: InterpolationParams = {},
  ): string => {
    const category = new Intl.PluralRules(intlLocale).select(count);
    const localized = getTranslationMessage(locale, fallbackLocale, key, source);
    const fallback = pathValue(source[fallbackLocale], key);
    const localizedForms = localized && typeof localized === 'object' ? localized as Record<string, unknown> : undefined;
    const fallbackForms = fallback && typeof fallback === 'object' ? fallback as Record<string, unknown> : undefined;
    const message = localizedForms?.[category] ?? localizedForms?.other ?? fallbackForms?.[category] ?? fallbackForms?.other;
    return typeof message === 'string' ? interpolate(message, { ...params, count }) : key;
  };

  return { locale, t, tPlural } as const;
}

export const localeCatalogs: DeepReadonly<typeof catalogs> = catalogs;
