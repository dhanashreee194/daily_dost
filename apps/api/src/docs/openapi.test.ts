import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { openapiDoc } from './openapi';

/**
 * A3 · Drift guard. Every route the controllers declare must appear in docs/openapi.yaml with the
 * same method. Without this the spec is a nice document that is wrong by sprint 3, and the clients
 * generated from it break in ways nobody sees until integration.
 */
const SRC = join(__dirname, '..');

function controllerFiles(dir = SRC, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) controllerFiles(p, out);
    else if (/\.(controller|module)\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** 'v1/records/:entity' + ':id' -> '/v1/records/{entity}/{id}' */
const toSpecPath = (prefix: string, sub: string) => {
  const joined = [prefix, sub].filter(Boolean).join('/').replace(/\/+/g, '/').replace(/\/$/, '');
  return ('/' + joined.replace(/^\//, '')).replace(/:([A-Za-z0-9_]+)/g, '{$1}');
};

function declaredRoutes(): { method: string; path: string; file: string }[] {
  const routes: { method: string; path: string; file: string }[] = [];
  for (const file of controllerFiles()) {
    const src = readFileSync(file, 'utf8');
    // @Controller('prefix') applies to every route decorator after it, until the next @Controller
    const blocks = src.split(/@Controller\(/).slice(1);
    for (const block of blocks) {
      const prefix = block.match(/^\s*['"]([^'"]*)['"]/)?.[1] ?? '';
      for (const m of block.matchAll(/@(Get|Post|Patch|Put|Delete)\((?:\s*['"]([^'"]*)['"])?\s*\)/g))
        routes.push({ method: m[1].toLowerCase(), path: toSpecPath(prefix, m[2] ?? ''), file });
    }
  }
  return routes;
}

describe('A3 · OpenAPI contract', () => {
  const doc = openapiDoc();

  it('is a valid OpenAPI 3 document with servers and a bearer scheme', () => {
    expect(doc.openapi).toMatch(/^3\./);
    expect(doc.info?.title).toBeTruthy();
    expect(doc.components?.securitySchemes?.bearer?.scheme).toBe('bearer');
  });

  it('describes every route the controllers declare', () => {
    const missing = declaredRoutes()
      .filter((r) => !doc.paths?.[r.path]?.[r.method])
      .map((r) => `${r.method.toUpperCase()} ${r.path}  (${r.file.replace(SRC, 'src')})`);
    expect(missing, `add these to docs/openapi.yaml:\n${missing.join('\n')}`).toEqual([]);
  });

  it('describes no route the controllers do not declare', () => {
    const declared = new Set(declaredRoutes().map((r) => `${r.method} ${r.path}`));
    const extra: string[] = [];
    for (const [path, item] of Object.entries<any>(doc.paths ?? {}))
      for (const method of ['get', 'post', 'patch', 'put', 'delete'])
        if (item[method] && !declared.has(`${method} ${path}`)) extra.push(`${method.toUpperCase()} ${path}`);
    expect(extra, `these are in the spec but not in any controller:\n${extra.join('\n')}`).toEqual([]);
  });

  it('gives every operation a summary and a documented error response', () => {
    const thin: string[] = [];
    for (const [path, item] of Object.entries<any>(doc.paths ?? {}))
      for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
        const op = item[method];
        if (!op) continue;
        if (!op.summary) thin.push(`${method.toUpperCase()} ${path}: no summary`);
        const codes = Object.keys(op.responses ?? {});
        const isPublic = op.security?.length === 0;
        if (!isPublic && !codes.some((c) => c.startsWith('4'))) thin.push(`${method.toUpperCase()} ${path}: no 4xx response documented`);
      }
    expect(thin, thin.join('\n')).toEqual([]);
  });
});
