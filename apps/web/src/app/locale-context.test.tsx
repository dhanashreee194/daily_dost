import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type Locale } from '@simplecrm/shared';
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  formatLocalizedNumber,
  initialWebLocale,
  LanguageSelectorControl,
  persistWebLocale,
  resolveWebLocale,
  WEB_LOCALE_STORAGE_KEY,
} from './locale-context';
import { loadWebTranslator } from './web-translator';

describe('web locale management', () => {
  it('chooses supported stored locales first and safely falls back', () => {
    expect(resolveWebLocale('hi-IN', 'mr-IN')).toBe('hi');
    expect(resolveWebLocale('not-a-locale', 'mr-IN')).toBe('mr');
    expect(resolveWebLocale('not-a-locale', 'fr-FR')).toBe('en');
    expect(initialWebLocale(() => { throw new Error('storage blocked'); }, 'hi-IN')).toBe('hi');
  });

  it('persists locale preferences and tolerates storage failures', () => {
    let saved = '';
    const storage = { setItem: (key: string, value: string) => { expect(key).toBe(WEB_LOCALE_STORAGE_KEY); saved = value; } };
    expect(persistWebLocale('mr', storage)).toBe(true);
    expect(saved).toBe('mr');
    expect(persistWebLocale('hi', { setItem: () => { throw new Error('blocked'); } })).toBe(false);
  });

  it('renders the English selector with an accessible name and all locale options', () => {
    const html = renderToStaticMarkup(<LanguageSelectorControl locale="en" label="Language" onChange={() => undefined} />);
    expect(html).toContain('aria-label="Language"');
    expect(html).toContain('<option value="en"');
    expect(html).toContain('>English</option>');
    expect(html).toContain('<option value="hi"');
    expect(html).toContain('>हिन्दी</option>');
    expect(html).toContain('<option value="mr"');
    expect(html).toContain('>मराठी</option>');
  });

  it('loads shared web translators for English, Hindi, and Marathi on demand', async () => {
    const expected: Record<Locale, string> = { en: 'Sign in', hi: 'साइन इन करें', mr: 'साइन इन करा' };
    for (const locale of ['en', 'hi', 'mr'] as const) {
      const translator = await loadWebTranslator(locale);
      expect(translator.locale).toBe(locale);
      expect(translator.t('web.login.signIn')).toBe(expected[locale]);
    }
  });

  it('uses shared interpolation, plural rules, and an explicit missing-key fallback', async () => {
    const hi = await loadWebTranslator('hi-IN');
    expect(hi.t('web.home.score', { score: 12 })).toContain('12');
    expect(hi.tPlural('web.leadList.leadCount', 0)).toContain('0');
    expect(hi.tPlural('web.leadList.leadCount', 1)).toContain('1');
    expect(hi.tPlural('web.leadList.leadCount', 4)).toContain('4');
    expect(hi.t('web.missing.key' as never)).toBe('web.missing.key');
  });

  it('formats numbers, currency, and dates with active locale conventions', () => {
    const amount = 1234567;
    expect(formatLocalizedNumber('en', amount)).toContain('12,34,567');
    expect(formatLocalizedCurrency('mr', amount)).toContain('₹');
    expect(formatLocalizedDate('hi', new Date('2025-01-02T00:00:00Z'))).not.toBe(formatLocalizedDate('en', new Date('2025-01-02T00:00:00Z')));
  });
});
