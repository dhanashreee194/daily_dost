#!/usr/bin/env node
/**
 * B31 · Module boundary check. Three people own different folders in one app, so the rules that
 * keep them out of each other's way have to fail CI, not review.
 *
 *  1. A file in features/<x>/ may not import from features/<y>/.
 *     Cross-feature needs go through app/, ui/, sync/ or @simplecrm/shared.
 *  2. app/, ui/, sync/ and i18n/ may not import from features/ — except the shell files that
 *     compose the app (ALLOWED_COMPOSERS), which is where routes and modals are wired up.
 *  3. No raw colour literals inside features/ or ui/*.tsx: colours come from the design tokens.
 *
 * Deliberately dependency-free and ~100 lines: it runs in CI before anything is installed
 * beyond the workspace itself, and a rule nobody can read is a rule nobody keeps.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, posix } from 'node:path';

const ROOTS = ['apps/web/src', 'apps/mobile/src'];
// routes.ts is the mobile registry (no JSX in it, hence .ts); routes.tsx is the web one.
const ALLOWED_COMPOSERS = ['app/App.tsx', 'app/Shell.tsx', 'app/routes.tsx', 'app/routes.ts'];
const HEX = /#[0-9a-fA-F]{3,8}\b/;
const IMPORT = /(?:^|\n)\s*(?:import|export)[^;\n]*?from\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(p);
  }
  return out;
};

/** 'apps/web/src/features/leads/LeadList.tsx' -> 'leads' */
const featureOf = (rel) => rel.match(/(?:^|\/)features\/([^/]+)\//)?.[1] ?? null;

const problems = [];
for (const root of ROOTS) {
  let files;
  try { files = walk(root); } catch { continue; } // app not present in this checkout
  for (const file of files) {
    const rel = posix.join(...relative(root, file).split(/[\\/]/));
    const src = readFileSync(file, 'utf8');
    const mine = featureOf(rel);

    if (!/\.css$/.test(file)) {
      for (const m of src.matchAll(IMPORT)) {
        const spec = m[1] ?? m[2];
        if (!spec?.startsWith('.')) continue;
        // resolve the specifier against this file's folder, in posix terms
        const dir = rel.split('/').slice(0, -1);
        const parts = [...dir, ...spec.split('/')];
        const resolved = [];
        for (const p of parts) {
          if (p === '.' || p === '') continue;
          if (p === '..') resolved.pop();
          else resolved.push(p);
        }
        const target = resolved.join('/');
        const theirs = featureOf(target + '/');
        if (mine && theirs && theirs !== mine)
          problems.push(`${file}: features/${mine} imports features/${theirs} (“${spec}”). Go through app/, ui/, sync/ or @simplecrm/shared.`);
        if (!mine && theirs && !ALLOWED_COMPOSERS.includes(rel))
          problems.push(`${file}: ${rel} imports features/${theirs} (“${spec}”). Only ${ALLOWED_COMPOSERS.join(', ')} may compose features.`);
      }
    }

    const tokenFile = /ui\/(tokens\.css|styles\.css|theme\.ts)$/.test(rel);
    if (!tokenFile && (mine || rel.startsWith('ui/'))) {
      src.split('\n').forEach((line, i) => {
        if (HEX.test(line)) problems.push(`${file}:${i + 1}: raw colour ${line.match(HEX)[0]} — use a design token (ui/tokens.css, ui/theme.ts).`);
      });
    }
  }
}

if (problems.length) {
  console.error(`\n✖ ${problems.length} module-boundary problem(s):\n`);
  for (const p of problems) console.error('  ' + p);
  console.error('\nSee docs/06-task-split-3-devs.md §10.6.\n');
  process.exit(1);
}
console.log('✓ module boundaries clean');
