import { LEAD_MESSAGES, leadPatchSchema, TEMPERATURES } from './entities';

/**
 * B6 · The lead form as data: what the person typed (all strings, as inputs give them), turned
 * into the patch the server accepts, or into one message per field.
 *
 * The rules are `leadPatchSchema` itself, with the fields a new lead must have made required, so
 * a form can never accept what the server will refuse, and both say it in the same words
 * (LEAD_MESSAGES). Two rules need the workspace, which the schema cannot know: the stage and the
 * source must be ones this workspace has.
 */
export interface LeadDraft {
  name: string;
  company: string;
  phone: string;
  email: string;
  interest: string;
  source: string;
  stage: string;
  temp: string;
  /** As typed, in major units: "1,50,000" or "1500.50". */
  value: string;
  currency: string;
  nextAction: string;
  /** From `<input type="datetime-local">`: "2026-12-20T10:30", local time, or "". */
  nextActionAt: string;
  note: string;
  tags: string[];
  waOptIn: boolean;
  ownerId: string;
}

export const emptyLeadDraft = (o: { stage: string; currency: string; ownerId: string }): LeadDraft => ({
  name: '', company: '', phone: '', email: '', interest: '', source: '', stage: o.stage, temp: 'Warm',
  value: '', currency: o.currency, nextAction: '', nextActionAt: '', note: '', tags: [], waOptIn: false, ownerId: o.ownerId,
});

const leadCreateSchema = leadPatchSchema.required({
  name: true, stage: true, temp: true, valueMinor: true, currency: true, ownerId: true, tags: true, waOptIn: true,
});

/** "1,50,000" → 15000000 paise. NaN when it is not an amount. Empty means zero. */
export function parseMoney(v: string): number {
  const s = v.replace(/[,\s₹$€£]/g, '');
  if (!s) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
}

/** Lower-cased, trimmed, `#` dropped, inner spaces to dashes: tags match however they were typed. */
export const normaliseTag = (t: string) => t.trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase();

export type LeadFormErrors = Partial<Record<keyof LeadDraft, string>>;

/**
 * Validates a draft. On success, `patch` is ready for `engine.create('leads', patch)`. Empty text
 * becomes null, the amount becomes minor units, a local date-time becomes ISO.
 */
export function draftToLeadPatch(
  d: LeadDraft,
  ws: { stages: string[]; sources: string[] },
): { ok: true; patch: Record<string, unknown> } | { ok: false; errors: LeadFormErrors } {
  const errors: LeadFormErrors = {};
  const text = (v: string) => (v.trim() ? v.trim() : null);

  const valueMinor = parseMoney(d.value);
  if (Number.isNaN(valueMinor)) errors.value = LEAD_MESSAGES.value;

  let nextActionAt: string | null = null;
  if (d.nextActionAt) {
    const t = new Date(d.nextActionAt);
    if (Number.isNaN(t.getTime())) errors.nextActionAt = LEAD_MESSAGES.nextActionAt;
    else nextActionAt = t.toISOString();
  }

  const patch: Record<string, unknown> = {
    name: d.name.trim(), company: text(d.company), phone: text(d.phone), email: text(d.email),
    interest: text(d.interest), source: text(d.source), stage: d.stage, temp: d.temp,
    valueMinor: Number.isNaN(valueMinor) ? 0 : valueMinor, currency: d.currency.trim().toUpperCase(),
    nextAction: text(d.nextAction), nextActionAt, note: text(d.note),
    tags: [...new Set(d.tags.map(normaliseTag).filter(Boolean))], waOptIn: d.waOptIn, ownerId: d.ownerId,
  };

  const parsed = leadCreateSchema.safeParse(patch);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = (issue.path[0] === 'valueMinor' ? 'value' : issue.path[0]) as keyof LeadDraft;
      errors[field] ??= issue.message;
    }
  }
  if (!ws.stages.includes(d.stage)) errors.stage ??= LEAD_MESSAGES.stage;
  if (!(TEMPERATURES as readonly string[]).includes(d.temp)) errors.temp ??= 'Choose Hot, Warm or Cold.';
  if (patch.source && !ws.sources.includes(patch.source as string)) errors.source ??= 'Choose one of this workspace’s sources.';

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, patch: parsed.success ? parsed.data : patch };
}
