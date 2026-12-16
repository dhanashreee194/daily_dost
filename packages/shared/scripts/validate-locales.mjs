import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOCALES = ['en', 'hi', 'mr'];
const pluralCategories = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
const keyPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
const placeholderPattern = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function inspectCatalog(catalog, locale, errors) {
  const entries = new Map();
  if (!isObject(catalog)) {
    errors.push(`${locale}: catalog root must be an object`);
    return entries;
  }

  const visit = (node, prefix) => {
    if (!isObject(node)) {
      errors.push(`${locale}: ${prefix || '(root)'} must be an object`);
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (!keyPattern.test(key)) errors.push(`${locale}: invalid key segment "${key}" at ${fullKey}`);
      if (typeof value === 'string') {
        if (!value.trim()) errors.push(`${locale}: ${fullKey} must not be empty`);
        entries.set(fullKey, { kind: 'message', forms: { message: value } });
        continue;
      }
      if (!isObject(value)) {
        errors.push(`${locale}: ${fullKey} must be a string, namespace object, or plural object`);
        continue;
      }

      const childKeys = Object.keys(value);
      if (childKeys.length === 0) {
        errors.push(`${locale}: ${fullKey} must not be an empty object`);
        continue;
      }
      const isPlural = childKeys.some((child) => pluralCategories.has(child));
      if (isPlural) {
        if (!childKeys.every((child) => pluralCategories.has(child))) {
          errors.push(`${locale}: ${fullKey} mixes plural categories with non-category keys`);
        }
        if (!Object.hasOwn(value, 'other')) errors.push(`${locale}: ${fullKey} plural forms require "other"`);
        for (const [category, message] of Object.entries(value)) {
          if (!pluralCategories.has(category)) continue;
          if (typeof message !== 'string' || !message.trim()) {
            errors.push(`${locale}: ${fullKey}.${category} must be a non-empty string`);
          } else if (!placeholdersIn(message).includes('count')) {
            errors.push(`${locale}: ${fullKey}.${category} must interpolate {{count}}`);
          }
        }
        entries.set(fullKey, { kind: 'plural', forms: value });
        continue;
      }
      visit(value, fullKey);
    }
  };

  visit(catalog, '');
  return entries;
}

const placeholdersIn = (message) => [...String(message).matchAll(placeholderPattern)].map((match) => match[1]).sort();

export function validateCatalogs(catalogs) {
  const errors = [];
  const entriesByLocale = {};
  for (const locale of LOCALES) {
    if (!Object.hasOwn(catalogs ?? {}, locale)) {
      errors.push(`${locale}: catalog is missing`);
      entriesByLocale[locale] = new Map();
    } else {
      entriesByLocale[locale] = inspectCatalog(catalogs[locale], locale, errors);
    }
  }

  const canonical = entriesByLocale.en;
  for (const locale of LOCALES.filter((entry) => entry !== 'en')) {
    const entries = entriesByLocale[locale];
    for (const [key, expected] of canonical) {
      const actual = entries.get(key);
      if (!actual) {
        errors.push(`${locale}: missing translation key "${key}"`);
        continue;
      }
      if (actual.kind !== expected.kind) {
        errors.push(`${locale}: "${key}" has structure ${actual.kind}; expected ${expected.kind}`);
        continue;
      }
      if (expected.kind === 'plural') {
        const expectedCategories = Object.keys(expected.forms).sort();
        const actualCategories = Object.keys(actual.forms).sort();
        if (JSON.stringify(expectedCategories) !== JSON.stringify(actualCategories)) {
          errors.push(`${locale}: "${key}" plural categories differ; expected ${expectedCategories.join(', ')}, found ${actualCategories.join(', ')}`);
        }
        for (const category of expectedCategories) {
          if (typeof expected.forms[category] !== 'string' || typeof actual.forms[category] !== 'string') continue;
          if (JSON.stringify(placeholdersIn(actual.forms[category])) !== JSON.stringify(placeholdersIn(expected.forms[category]))) {
            errors.push(`${locale}: "${key}.${category}" interpolation placeholders differ from en`);
          }
        }
      } else if (JSON.stringify(placeholdersIn(actual.forms.message)) !== JSON.stringify(placeholdersIn(expected.forms.message))) {
        errors.push(`${locale}: "${key}" interpolation placeholders differ from en`);
      }
    }
    for (const key of entries.keys()) {
      if (!canonical.has(key)) errors.push(`${locale}: unexpected translation key "${key}"`);
    }
  }
  return errors;
}

export async function loadCatalogs(catalogDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/i18n/catalogs')) {
  const catalogs = {};
  const errors = [];
  for (const locale of LOCALES) {
    try {
      const base = JSON.parse(await readFile(path.join(catalogDirectory, `${locale}.json`), 'utf8'));
      const web = JSON.parse(await readFile(path.join(catalogDirectory, 'web', `${locale}.json`), 'utf8'));
      catalogs[locale] = { ...base, web };
    } catch (error) {
      errors.push(`${locale}: could not read catalog (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return { catalogs, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { catalogs, errors: loadErrors } = await loadCatalogs();
  const errors = [...loadErrors, ...validateCatalogs(catalogs)];
  if (errors.length) {
    console.error(`Locale validation failed with ${errors.length} issue(s):`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else {
    console.log(`Locale catalogs valid: ${LOCALES.join(', ')}; keys, structures, plural forms, and interpolation placeholders match.`);
  }
}
