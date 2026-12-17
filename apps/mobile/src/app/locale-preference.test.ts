import { describe, expect, it } from 'vitest';
import { createTranslator } from '../../../../packages/shared/src';
import { localeCatalogs } from '../../../../packages/shared/src/i18n';
import { LOCALE_STORAGE_KEY, persistLocale, restoreLocale, type LocaleStorage } from './locale-preference';

function memoryStore(initial: string | null = null) {
  let value = initial;
  const storage: LocaleStorage = {
    getItemAsync: async (key) => { expect(key).toBe(LOCALE_STORAGE_KEY); return value; },
    setItemAsync: async (key, next) => { expect(key).toBe(LOCALE_STORAGE_KEY); value = next; },
  };
  return { storage, read: () => value };
}

describe('mobile locale preference', () => {
  it.each(['en', 'hi', 'mr'] as const)('persists and restores %s across provider restarts', async (locale) => {
    const store = memoryStore();
    await persistLocale(store.storage, locale);
    expect(await restoreLocale(store.storage)).toBe(locale);
    expect(store.read()).toBe(locale);
    expect(createTranslator(locale).t('mobile.language')).not.toBe('mobile.language');
  });

  it('falls back safely for invalid saved values and repairs storage', async () => {
    const store = memoryStore('fr-CA');
    expect(await restoreLocale(store.storage)).toBe('en');
    expect(store.read()).toBe('en');
  });

  it('defaults to English if no selection was saved', async () => {
    const store = memoryStore();
    expect(await restoreLocale(store.storage)).toBe('en');
    expect(store.read()).toBe('en');
  });

  it('uses shared interpolation, pluralization and missing-key behavior for every locale', () => {
    for (const locale of ['en', 'hi', 'mr'] as const) {
      const translator = createTranslator(locale);
      expect(translator.t('mobile.home.openLead', { name: 'Asha' })).toContain('Asha');
      expect(translator.tPlural('common.itemCount', 0)).toContain('0');
      expect(translator.t('common.save')).not.toBe('common.save');
      expect((translator.t as (key: string) => string)('missing.mobile.key')).toBe('missing.mobile.key');
    }
  });

  it.each(['hi', 'mr'] as const)('has no untranslated mobile catalog values in %s', (locale) => {
    const flatten = (value: Record<string, unknown>, prefix = '', result: Record<string, string> = {}) => {
      for (const [key, child] of Object.entries(value)) {
        if (typeof child === 'string') result[`${prefix}${key}`] = child;
        else flatten(child as Record<string, unknown>, `${prefix}${key}.`, result);
      }
      return result;
    };
    const english = flatten(localeCatalogs.en.mobile as Record<string, unknown>);
    const localized = flatten(localeCatalogs[locale].mobile as Record<string, unknown>);
    const approvedProperNames = new Set(['leads.whatsapp', 'leads.phoneExample']);
    const untranslated = Object.entries(english)
      .filter(([key, value]) => localized[key] === value && !approvedProperNames.has(key))
      .map(([key]) => key);
    expect(untranslated).toEqual([]);
  });
});
