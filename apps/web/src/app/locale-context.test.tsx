import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createTranslator, resolveLocale, type Locale } from '@simplecrm/shared';
import {
  formatLocalizedCurrency,
  formatLocalizedDate,
  formatLocalizedNumber,
  initialWebLocale,
  LanguageSelector,
  LocaleProvider,
  persistWebLocale,
  resolveWebLocale,
  WEB_LOCALE_STORAGE_KEY,
  useLocale,
} from './locale-context';

function Preview() {
  const { t } = useLocale();
  return <><LanguageSelector /><p>{t('web.login.signIn')}</p></>;
}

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

  it.each([
    ['en', 'Sign in'], ['hi', 'साइन इन करें'], ['mr', 'साइन इन करा'],
  ] as [Locale, string][])('renders the %s locale and accessible language selector', (locale, label) => {
    const html = renderToStaticMarkup(<LocaleProvider initialLocale={locale}><Preview /></LocaleProvider>);
    const accessibleLabel = locale === 'en' ? 'Language' : 'भाषा';
    expect(html).toContain(label);
    expect(html).toContain(`aria-label="${accessibleLabel}"`);
    expect(html).toContain('<option value="en"');
    expect(html).toContain('>English</option>');
    expect(html).toContain('<option value="hi"');
    expect(html).toContain('>हिन्दी</option>');
    expect(html).toContain('<option value="mr"');
    expect(html).toContain('>मराठी</option>');
  });

  it('uses shared interpolation, plural rules, and an explicit missing-key fallback', () => {
    const hi = createTranslator('hi-IN');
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
