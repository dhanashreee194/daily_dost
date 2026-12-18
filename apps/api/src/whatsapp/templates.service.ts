import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { templateDraftSchema, templateProblems, type TemplateStatus, type TemplateVariable } from '@simplecrm/shared';
import { decrypt } from '../common/crypto';
import { DbService } from '../db/db.service';
import { META_TEMPLATE_API, MetaApiError, mapMetaStatus, metaPayload, rejectionText, type MetaTemplate, type MetaTemplateApi } from './meta-templates';

const COLS = `id, name, language, category, body, footer, variables, status, meta_template_id, rejected_reason,
              submitted_at, status_synced_at, created_at, updated_at`;
const EDITABLE: TemplateStatus[] = ['DRAFT', 'REJECTED'];

const view = (r: any) => ({
  id: r.id, name: r.name, language: r.language, category: r.category, body: r.body, footer: r.footer ?? null,
  variables: (r.variables ?? []) as TemplateVariable[], status: r.status as TemplateStatus,
  metaTemplateId: r.meta_template_id ?? null, rejectedReason: r.rejected_reason ?? null,
  rejectedText: r.status === 'REJECTED' ? rejectionText(r.rejected_reason) : null,
  submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
  statusSyncedAt: r.status_synced_at ? new Date(r.status_synced_at).toISOString() : null,
  updatedAt: new Date(r.updated_at).toISOString(),
});

function parseDraft(body: unknown) {
  const p = templateDraftSchema.safeParse(body);
  if (!p.success) throw new BadRequestException({ error: 'validation_failed', details: p.error.flatten() });
  return p.data;
}

/**
 * C14 · Template manager. Drafts live here; submitting sends one to Meta for review, and the review
 * result comes back through the template-status webhook or, if that is missed, the 15-minute poll.
 */
@Injectable()
export class TemplatesService {
  constructor(private db: DbService, @Inject(META_TEMPLATE_API) private meta: MetaTemplateApi) {}

  async list(tenantId: string, status?: TemplateStatus) {
    return this.db.tx(tenantId, async (c) =>
      (await c.query(`select ${COLS} from whatsapp_templates where ($1::text is null or status = $1) order by name, language`, [status ?? null])).rows.map(view));
  }

  async create(tenantId: string, body: unknown) {
    const d = parseDraft(body);
    try {
      return await this.db.tx(tenantId, async (c) => view((await c.query(
        `insert into whatsapp_templates (tenant_id, name, language, category, body, footer, variables, status)
         values (current_setting('app.tenant_id')::uuid, $1, $2, $3, $4, $5, $6, 'DRAFT') returning ${COLS}`,
        [d.name, d.language, d.category, d.body, d.footer ?? null, JSON.stringify(d.variables)])).rows[0]));
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException({ error: 'template_exists', message: 'A template with this name and language exists.' });
      throw e;
    }
  }

  /** Drafts and rejected templates can be edited; an edit puts a rejected one back to draft. */
  async update(tenantId: string, id: string, body: unknown) {
    const d = parseDraft(body);
    return this.db.tx(tenantId, async (c) => {
      const cur = (await c.query(`select status, name, language, meta_template_id from whatsapp_templates where id = $1 for update`, [id])).rows[0];
      if (!cur) throw new NotFoundException({ error: 'not_found' });
      if (!EDITABLE.includes(cur.status)) throw new ConflictException({ error: 'not_editable', message: `A ${cur.status.toLowerCase()} template cannot be edited; copy it instead.` });
      // Once Meta has seen it, Meta knows it by name and language, so both stay as they are.
      if (cur.meta_template_id && (cur.name !== d.name || cur.language !== d.language)) {
        throw new ConflictException({ error: 'not_editable', message: 'Keep the name and language when fixing a template Meta has reviewed.' });
      }
      return view((await c.query(
        `update whatsapp_templates set name = $2, language = $3, category = $4, body = $5, footer = $6, variables = $7,
                status = 'DRAFT', rejected_reason = null, updated_at = now()
          where id = $1 returning ${COLS}`,
        [id, d.name, d.language, d.category, d.body, d.footer ?? null, JSON.stringify(d.variables)])).rows[0]);
    });
  }

  private async account(tenantId: string) {
    const [a] = await this.db.query<{ waba_id: string | null; token_enc: string }>(
      `select waba_id, token_enc from whatsapp_accounts where tenant_id = $1`, [tenantId]);
    if (!a?.waba_id) throw new ConflictException({ error: 'whatsapp_not_connected', message: 'Connect a WhatsApp Business account first.' });
    return { wabaId: a.waba_id, token: decrypt(a.token_enc) };
  }

  private metaFailure(e: unknown): never {
    if (e instanceof MetaApiError) {
      throw new HttpException({ error: 'meta_rejected_request', status: e.status, message: e.metaMessage }, e.status >= 500 ? 502 : 422);
    }
    throw e;
  }

  async submit(tenantId: string, id: string) {
    const t = (await this.db.tx(tenantId, async (c) => (await c.query(`select ${COLS} from whatsapp_templates where id = $1`, [id])).rows[0]));
    if (!t) throw new NotFoundException({ error: 'not_found' });
    if (t.status !== 'DRAFT') throw new ConflictException({ error: 'not_a_draft', message: 'Only drafts can be submitted.' });
    const problems = templateProblems(t.body, t.variables ?? []);
    if (problems.length) throw new BadRequestException({ error: 'template_invalid', problems });
    const { wabaId, token } = await this.account(tenantId);
    let res!: { id: string; status?: string };
    try {
      if (t.meta_template_id) { await this.meta.edit(t.meta_template_id, token, metaPayload(t)); res = { id: t.meta_template_id, status: 'PENDING' }; }
      else res = await this.meta.create(wabaId, token, metaPayload(t));
    } catch (e) { this.metaFailure(e); }
    return this.db.tx(tenantId, async (c) => view((await c.query(
      `update whatsapp_templates set meta_template_id = $2, status = $3, submitted_at = now(), status_synced_at = now(), updated_at = now()
        where id = $1 returning ${COLS}`, [id, res.id, mapMetaStatus(res.status)])).rows[0]));
  }

  async remove(tenantId: string, id: string) {
    const t = await this.db.tx(tenantId, async (c) => (await c.query(`select name, meta_template_id from whatsapp_templates where id = $1`, [id])).rows[0]);
    if (!t) throw new NotFoundException({ error: 'not_found' });
    if (t.meta_template_id) {
      const { wabaId, token } = await this.account(tenantId);
      try { await this.meta.remove(wabaId, token, t.name); } catch (e) { if (!(e instanceof MetaApiError && e.status === 404)) this.metaFailure(e); }
    }
    await this.db.tx(tenantId, (c) => c.query(`delete from whatsapp_templates where id = $1`, [id]));
  }

  /** Pulls every template's review status from Meta. Returns how many rows changed. */
  async syncStatus(tenantId: string) {
    const { wabaId, token } = await this.account(tenantId);
    let remote: MetaTemplate[] = [];
    try { remote = await this.meta.list(wabaId, token); } catch (e) { this.metaFailure(e); }
    return this.db.tx(tenantId, async (c) => {
      let changed = 0;
      for (const m of remote) {
        const r = await c.query(
          `update whatsapp_templates set status = $4, rejected_reason = $5, meta_template_id = coalesce(meta_template_id, $1),
                  status_synced_at = now(), updated_at = case when status is distinct from $4 then now() else updated_at end
            where (meta_template_id = $1 or (meta_template_id is null and name = $2 and language = $3))
              and (status is distinct from $4 or rejected_reason is distinct from $5 or meta_template_id is null)`,
          [m.id, m.name, m.language, mapMetaStatus(m.status), m.status === 'REJECTED' ? m.rejected_reason ?? null : null]);
        changed += r.rowCount ?? 0;
      }
      await c.query(`update whatsapp_templates set status_synced_at = now() where meta_template_id is not null`);
      return changed;
    });
  }

  /** Every connected tenant, one after another; used by the poll. */
  async syncAll(onError: (tenantId: string, e: unknown) => void = () => undefined) {
    let tenants = 0;
    for (const { tenant_id } of await this.db.query<{ tenant_id: string }>(`select tenant_id from whatsapp_accounts where waba_id is not null`)) {
      try { await this.syncStatus(tenant_id); tenants++; } catch (e) { onError(tenant_id, e); }
    }
    return tenants;
  }

  /** Meta's `message_template_status_update` webhook. Unknown accounts and templates are ignored. */
  async onWebhook(payload: any) {
    for (const entry of payload?.entry ?? []) {
      for (const ch of entry.changes ?? []) {
        if (ch?.field !== 'message_template_status_update') continue;
        const v = ch.value ?? {};
        const [acct] = await this.db.query<{ tenant_id: string }>(`select tenant_id from whatsapp_accounts where waba_id = $1`, [String(entry.id ?? '')]);
        if (!acct) continue;
        const status = mapMetaStatus(v.event);
        await this.db.tx(acct.tenant_id, (c) => c.query(
          `update whatsapp_templates set status = $4, rejected_reason = $5, meta_template_id = coalesce(meta_template_id, $1),
                  status_synced_at = now(), updated_at = now()
            where meta_template_id = $1 or (meta_template_id is null and name = $2 and language = $3)`,
          [String(v.message_template_id ?? ''), v.message_template_name ?? '', v.message_template_language ?? '', status,
            status === 'REJECTED' ? v.reason ?? null : null]));
      }
    }
  }
}
