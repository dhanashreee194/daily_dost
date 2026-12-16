import { createTranslator, localeCatalogs, resolveLocale, type Locale } from '@simplecrm/shared';

/** Load the English fallback and selected web catalog on demand for the web bundle. */
export async function loadWebTranslator(localeName: string | null | undefined) {
  const locale = resolveLocale(localeName);
  const selectedImport = locale === 'en'
    ? import('@simplecrm/shared/src/i18n/catalogs/web/en.json')
    : locale === 'hi'
      ? import('@simplecrm/shared/src/i18n/catalogs/web/hi.json')
      : import('@simplecrm/shared/src/i18n/catalogs/web/mr.json');
  const [englishModule, localeModule] = await Promise.all([
    import('@simplecrm/shared/src/i18n/catalogs/web/en.json'),
    selectedImport,
  ]);
  const source = {
    ...localeCatalogs,
    en: { ...localeCatalogs.en, web: englishModule.default },
    [locale]: { ...localeCatalogs[locale], web: localeModule.default },
  } as Partial<Record<Locale, unknown>>;
  return createTranslator(locale, { catalogs: source });
}
