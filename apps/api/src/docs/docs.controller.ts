import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { openapiDoc, openapiYaml } from './openapi';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const METHODS = ['get', 'post', 'patch', 'put', 'delete'] as const;

/**
 * A3 · The contract, served three ways: JSON for generators, YAML for humans who like diffs, and a
 * rendered page at /docs. The page is built on the server from the same document — no CDN, no inline
 * script, so it works behind the strict CSP and with no internet connection.
 */
@Controller('docs')
export class DocsController {
  @Public() @Get()
  @Header('content-type', 'text/html; charset=utf-8')
  page(): string {
    const doc = openapiDoc();
    const byTag = new Map<string, string[]>();
    for (const [path, item] of Object.entries(doc.paths ?? {})) {
      for (const method of METHODS) {
        const op = (item as any)[method];
        if (!op) continue;
        const tag = op.tags?.[0] ?? 'other';
        const auth = op.security?.length === 0 ? '<span class="pub">public</span>' : '';
        const codes = Object.keys(op.responses ?? {}).join(' · ');
        byTag.set(tag, [...(byTag.get(tag) ?? []), `
          <li>
            <code class="m ${method}">${method.toUpperCase()}</code>
            <code class="p">${esc(path)}</code>${auth}
            <div class="s">${esc(op.summary)}</div>
            <div class="r">${esc(codes)}</div>
          </li>`]);
      }
    }
    const sections = [...byTag.entries()].map(([tag, items]) =>
      `<section><h2>${esc(tag)}</h2><ul>${items.join('')}</ul></section>`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(doc.info?.title)} ${esc(doc.info?.version)}</title>
<style>
 :root{--ink:#1b2328;--muted:#5c6670;--line:#dfe3dd;--brand:#245a4b;--bg:#f6f7f5}
 body{font:15px/1.5 ui-sans-serif,system-ui,sans-serif;color:var(--ink);background:var(--bg);margin:0;padding:40px 24px}
 main{max-width:860px;margin:auto}
 h1{margin:0 0 4px} .ver{color:var(--muted);font-size:13px}
 .links{margin:16px 0 28px;display:flex;gap:12px}
 .links a{color:var(--brand)}
 section{margin-top:28px} h2{font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
 ul{list-style:none;padding:0;margin:0;display:grid;gap:8px}
 li{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px}
 code.m{font-weight:700;font-size:12px;padding:2px 7px;border-radius:5px;background:#eef1ee}
 code.m.get{color:#245a4b} code.m.post{color:#8a4a16} code.m.patch{color:#7a5b00}
 code.m.delete{color:#a03433} code.p{margin-left:8px}
 .pub{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 7px;margin-left:8px}
 .s{margin-top:6px} .r{color:var(--muted);font-size:12px;margin-top:3px}
</style></head><body><main>
<h1>${esc(doc.info?.title)}</h1><div class="ver">version ${esc(doc.info?.version)} · OpenAPI ${esc(doc.openapi)}</div>
<div class="links"><a href="/docs/openapi.json">openapi.json</a><a href="/docs/openapi.yaml">openapi.yaml</a></div>
${sections}</main></body></html>`;
  }

  @Public() @Get('openapi.json')
  json(): Record<string, unknown> { return openapiDoc(); }

  @Public() @Get('openapi.yaml')
  @Header('content-type', 'application/yaml; charset=utf-8')
  yaml(): string { return openapiYaml(); }
}
