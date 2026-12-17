import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalogs, validateCatalogs } from './validate-locales.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../../..');
const defaultRoots = ['apps/web/src', 'apps/mobile/src'].map((root) => path.join(repositoryRoot, root));
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const keyReference = /\b(?:t|tPlural)\s*\(\s*(['"])([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)+)\1/g;

export function extractKeysFromSource(source) {
  const keys = new Set();
  for (const match of source.matchAll(keyReference)) keys.add(match[2]);
  return keys;
}

async function sourceFiles(root) {
  const files = [];
  const visit = async (directory) => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name)) && !/\.(test|spec)\.[^.]+$/.test(entry.name)) files.push(absolute);
    }
  };
  await visit(root);
  return files;
}

export async function extractReferences(roots = defaultRoots) {
  const references = new Map();
  for (const root of roots) {
    for (const file of await sourceFiles(root)) {
      const source = await readFile(file, 'utf8');
      for (const key of extractKeysFromSource(source)) {
        const list = references.get(key) ?? [];
        list.push(path.relative(repositoryRoot, file));
        references.set(key, list);
      }
    }
  }
  return references;
}

export function compareTranslationKeys(references, catalog) {
  const keys = new Set(flattenKeys(catalog));
  return {
    missing: [...references.keys()].filter((key) => !keys.has(key)).sort(),
    unused: [...keys].filter((key) => !references.has(key)).sort(),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const roots = process.argv.slice(2).map((root) => path.resolve(repositoryRoot, root));
  const { catalogs, errors: loadErrors } = await loadCatalogs();
  const catalogErrors = [...loadErrors, ...validateCatalogs(catalogs)];
  if (catalogErrors.length) {
    console.error('Catalogs must validate before extraction results are reliable:');
    for (const error of catalogErrors) console.error(`- ${error}`);
    process.exitCode = 1;
  } else {
    const references = await extractReferences(roots.length ? roots : defaultRoots);
    const { missing, unused } = compareTranslationKeys(references, catalogs.en);
    console.log(`Scanned ${roots.length ? roots.join(', ') : 'apps/web/src and apps/mobile/src'}`);
    console.log(`Found ${references.size} referenced translation key(s).`);
    if (missing.length) {
      console.error('Missing catalog keys:');
      for (const key of missing) console.error(`- ${key} (used by ${references.get(key).join(', ')})`);
      process.exitCode = 1;
    } else {
      console.log('No referenced keys are missing from the catalogs.');
    }
    if (unused.length) {
      console.log(`Potentially unused catalog keys (${unused.length}):`);
      for (const key of unused) console.log(`- ${key}`);
    } else {
      console.log('No potentially unused catalog keys.');
    }
  }
}

function flattenKeys(node, prefix = '', result = []) {
  for (const [key, value] of Object.entries(node)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') result.push(fullKey);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const isPlural = Object.hasOwn(value, 'other') && Object.values(value).every((form) => typeof form === 'string');
      if (isPlural) result.push(fullKey);
      else flattenKeys(value, fullKey, result);
    }
  }
  return result;
}
