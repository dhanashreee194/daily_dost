import type { TemplateStatus, TemplateVariable } from '@simplecrm/shared';

/** C14 · The part of Meta's Graph API the template manager uses. Swapped for a fake in tests. */
export interface MetaTemplate { id: string; name: string; language: string; status: string; rejected_reason?: string | null }
export interface MetaTemplateApi {
  create(wabaId: string, token: string, payload: Record<string, unknown>): Promise<{ id: string; status?: string }>;
  list(wabaId: string, token: string): Promise<MetaTemplate[]>;
  remove(wabaId: string, token: string, name: string): Promise<void>;
  /** A rejected template is fixed in place at Meta, under the same id. */
  edit(templateId: string, token: string, payload: Record<string, unknown>): Promise<void>;
}
export const META_TEMPLATE_API = Symbol('META_TEMPLATE_API');

export class MetaApiError extends Error {
  constructor(public readonly status: number, public readonly metaMessage: string) { super(`meta_http_${status}`); }
}

const graph = (path: string) => `https://graph.facebook.com/${process.env.WA_GRAPH_VERSION ?? 'v21.0'}/${path}`;

async function call(url: string, token: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new MetaApiError(res.status, String(body?.error?.error_user_msg ?? body?.error?.message ?? 'request failed').slice(0, 500));
  return body;
}

export class GraphTemplateApi implements MetaTemplateApi {
  async create(wabaId: string, token: string, payload: Record<string, unknown>) {
    const b = await call(graph(`${encodeURIComponent(wabaId)}/message_templates`), token, { method: 'POST', body: JSON.stringify(payload) });
    return { id: String(b.id), status: b.status };
  }
  async list(wabaId: string, token: string) {
    const out: MetaTemplate[] = [];
    let url: string | null = graph(`${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,status,rejected_reason&limit=200`);
    for (let page = 0; url && page < 50; page++) {
      const b: any = await call(url, token);
      out.push(...(b.data ?? []).map((t: any) => ({ id: String(t.id), name: t.name, language: t.language, status: t.status, rejected_reason: t.rejected_reason ?? null })));
      url = b.paging?.next ?? null;
    }
    return out;
  }
  async edit(templateId: string, token: string, payload: Record<string, unknown>) {
    const { category, components } = payload;
    await call(graph(encodeURIComponent(templateId)), token, { method: 'POST', body: JSON.stringify({ category, components }) });
  }
  async remove(wabaId: string, token: string, name: string) {
    await call(graph(`${encodeURIComponent(wabaId)}/message_templates?name=${encodeURIComponent(name)}`), token, { method: 'DELETE' });
  }
}

/** Meta has more review states than the app shows; this folds them into ours. */
export function mapMetaStatus(s: string | null | undefined): TemplateStatus {
  switch ((s ?? '').toUpperCase()) {
    case 'APPROVED': case 'REINSTATED': case 'FLAGGED': return 'APPROVED';
    case 'REJECTED': return 'REJECTED';
    case 'PAUSED': return 'PAUSED';
    case 'DISABLED': case 'DELETED': case 'PENDING_DELETION': case 'LIMIT_EXCEEDED': return 'DISABLED';
    default: return 'PENDING';
  }
}

/** Meta's rejection codes, in words a marketer can act on. */
export function rejectionText(reason: string | null | undefined): string | null {
  if (!reason || reason === 'NONE') return null;
  const known: Record<string, string> = {
    INVALID_FORMAT: 'Meta says the format is invalid: check variables, length and formatting.',
    ABUSIVE_CONTENT: 'Meta flagged the content as abusive or against policy.',
    INCORRECT_CATEGORY: 'Meta says the category is wrong (for example, marketing content filed as utility).',
    PROMOTIONAL: 'Meta says this is promotional and must be in the MARKETING category.',
    TAG_CONTENT_MISMATCH: 'Meta says the content does not match the category or language.',
    SCAM: 'Meta flagged this as a possible scam.',
  };
  return known[reason] ?? `Meta rejected it: ${reason}`;
}

/** The body Meta's create-template call expects, with an example for every variable. */
export function metaPayload(t: { name: string; language: string; category: string; body: string; footer?: string | null; variables: TemplateVariable[] }) {
  const examples = [...t.variables].sort((a, b) => a.index - b.index).map((v) => v.example);
  const components: Record<string, unknown>[] = [
    { type: 'BODY', text: t.body, ...(examples.length ? { example: { body_text: [examples] } } : {}) },
  ];
  if (t.footer) components.push({ type: 'FOOTER', text: t.footer });
  return { name: t.name, language: t.language, category: t.category, components };
}
