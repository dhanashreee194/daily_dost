import { describe, expect, it } from 'vitest';
import { compareTranslationKeys, extractKeysFromSource } from '../scripts/extract-keys.mjs';
import { validateCatalogs } from '../scripts/validate-locales.mjs';
import { createTranslator, getTranslationMessage, localeCatalogs, resolveLocale } from './i18n';

describe('A31 shared localization', () => {
  it('loads complete English, Hindi, and Marathi catalogs', () => {
    expect(Object.keys(localeCatalogs).sort()).toEqual(['en', 'hi', 'mr']);
    expect(validateCatalogs(localeCatalogs)).toEqual([]);
  });

  it('looks up flat and nested messages with typed catalog keys', () => {
    expect(createTranslator('en').t('common.save')).toBe('Save');
    expect(createTranslator('hi').t('pipeline.empty')).toBe('इस चरण में कोई लीड नहीं है');
    expect(createTranslator('mr').t('auth.workspace')).toBe('वर्कस्पेस');
  });

  it('interpolates named parameters and leaves unspecified placeholders visible', () => {
    const { t } = createTranslator('hi-IN');
    expect(t('common.welcome', { name: 'Anu' })).toBe('स्वागत है, Anu');
    expect(t('common.welcome')).toBe('स्वागत है, {{name}}');
  });

  it('resolves regional tags and falls back to English for unsupported locales', () => {
    expect(resolveLocale('mr-IN')).toBe('mr');
    expect(createTranslator('fr-FR').locale).toBe('en');
    expect(createTranslator('fr-FR').t('common.save')).toBe('Save');
    expect(createTranslator('unknown', { fallbackLocale: 'hi' }).t('common.save')).toBe('सहेजें');
  });

  it('falls back to the configured catalog if a localized runtime entry is absent', () => {
    const partialCatalogs = {
      en: { common: { save: 'Save' } },
      hi: { common: {} },
      mr: {},
    };
    expect(getTranslationMessage('hi', 'en', 'common.save', partialCatalogs)).toBe('Save');
  });

  it.each([
    ['en', '0 items', '1 item', '2 items'],
    ['hi', '0 आइटम', '1 आइटम', '2 आइटम'],
    ['mr', '0 वस्तू', '1 वस्तू', '2 वस्तू'],
  ] as const)('uses %s plural rules for zero, one, and multiple counts', (locale, zero, one, multiple) => {
    const { tPlural } = createTranslator(locale);
    expect(tPlural('common.itemCount', 0)).toBe(zero);
    expect(tPlural('common.itemCount', 1)).toBe(one);
    expect(tPlural('common.itemCount', 2)).toBe(multiple);
  });

  it('reports missing keys, unexpected keys, and structure mismatches by locale', () => {
    const invalid = {
      en: { account: { save: 'Save', remove: 'Remove' } },
      hi: { account: { save: 'सहेजें', extra: 'अतिरिक्त' } },
      mr: { account: { save: 7, remove: 'काढा' } },
    };
    const errors = validateCatalogs(invalid);
    expect(errors).toContain('hi: missing translation key "account.remove"');
    expect(errors).toContain('hi: unexpected translation key "account.extra"');
    expect(errors).toContain('mr: account.save must be a string, namespace object, or plural object');
  });

  it('rejects invalid plural forms, empty strings, and placeholder mismatches', () => {
    const invalid = {
      en: { common: { welcome: 'Hello {{name}}', count: { one: '{{count}} item', other: '{{count}} items' } }, },
      hi: { common: { welcome: 'नमस्ते', count: { one: 'एक वस्तु' } } },
      mr: { common: { welcome: ' ', count: { one: '{{count}} वस्तू', other: '{{count}} वस्तू' } } },
    };
    const errors = validateCatalogs(invalid);
    expect(errors).toContain('hi: common.count plural forms require "other"');
    expect(errors).toContain('hi: common.count.one must interpolate {{count}}');
    expect(errors).toContain('hi: "common.welcome" interpolation placeholders differ from en');
    expect(errors).toContain('mr: common.welcome must not be empty');
  });

  it('extracts static keys from the documented t and tPlural call forms', () => {
    expect([...extractKeysFromSource(`t('common.save'); tPlural("pipeline.leadCount", count); t(dynamicKey);`)].sort())
      .toEqual(['common.save', 'pipeline.leadCount']);
  });

  it('reports missing source references and potentially unused catalog keys', () => {
    const references = new Map([
      ['common.save', ['apps/web/src/example.tsx']],
      ['unknown.key', ['apps/mobile/src/example.tsx']],
    ]);
    const report = compareTranslationKeys(references, localeCatalogs.en);
    expect(report.missing).toEqual(['unknown.key']);
    expect(report.unused).toContain('auth.email');
    expect(report.unused).not.toContain('common.save');
  });
});
