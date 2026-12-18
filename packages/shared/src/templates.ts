import { z } from 'zod';

/**
 * C14 · WhatsApp message templates. Meta numbers a body's variables {{1}}, {{2}}, … and needs an
 * example for each. A variable is filled from a lead field when the template is sent.
 */
export const TEMPLATE_CATEGORIES = ['MARKETING', 'UTILITY', 'AUTHENTICATION'] as const;
export const TEMPLATE_STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];
/** Lead fields a variable can be filled from; `custom` means the sender types it. */
export const TEMPLATE_FIELDS = ['firstName', 'name', 'company', 'interest', 'phone', 'custom'] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

const VAR_RE = /\{\{\s*(\d+)\s*\}\}/g;

/** The variable numbers a body uses, in order of first use. */
export function templateVariables(body: string): number[] {
  const seen: number[] = [];
  for (const m of body.matchAll(VAR_RE)) { const n = Number(m[1]); if (!seen.includes(n)) seen.push(n); }
  return seen;
}

/** Meta's rules a draft must meet before it can be submitted. Returns problems; empty means fine. */
export function templateProblems(body: string, variables: { index: number }[]): string[] {
  const used = templateVariables(body);
  const problems: string[] = [];
  const sorted = [...used].sort((a, b) => a - b);
  if (sorted.some((n, i) => n !== i + 1)) problems.push('Variables must be numbered {{1}}, {{2}}, … with no gaps.');
  if (/^\s*\{\{\s*\d+\s*\}\}/.test(body) || /\{\{\s*\d+\s*\}\}\s*$/.test(body)) problems.push('The message cannot start or end with a variable.');
  const mapped = new Set(variables.map((v) => v.index));
  for (const n of used) if (!mapped.has(n)) problems.push(`Variable {{${n}}} needs a field and an example.`);
  for (const n of mapped) if (!used.includes(n)) problems.push(`Variable {{${n}}} is mapped but not used in the message.`);
  return problems;
}

export const templateVariableSchema = z.object({
  index: z.number().int().min(1).max(20),
  field: z.enum(TEMPLATE_FIELDS),
  example: z.string().trim().min(1).max(200),
});
export type TemplateVariable = z.infer<typeof templateVariableSchema>;

export const templateDraftSchema = z.object({
  name: z.string().regex(/^[a-z0-9_]{1,512}$/, 'lowercase letters, digits and _ only'),
  language: z.string().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default('en'),
  category: z.enum(TEMPLATE_CATEGORIES).default('MARKETING'),
  body: z.string().trim().min(1).max(1024),
  footer: z.string().trim().max(60).nullable().optional(),
  variables: z.array(templateVariableSchema).max(20).default([]),
}).strict();
export type TemplateDraft = z.infer<typeof templateDraftSchema>;

/** The values to send for each variable, from the lead; `custom` ones come from `custom[index]`. */
export function fillTemplate(
  variables: TemplateVariable[],
  lead: { name?: string | null; company?: string | null; interest?: string | null; phone?: string | null },
  custom: Record<number, string> = {},
): string[] {
  const value = (v: TemplateVariable) => {
    switch (v.field) {
      case 'firstName': return (lead.name ?? '').trim().split(/\s+/)[0] || v.example;
      case 'name': return lead.name?.trim() || v.example;
      case 'company': return lead.company?.trim() || v.example;
      case 'interest': return lead.interest?.trim() || v.example;
      case 'phone': return lead.phone?.trim() || v.example;
      default: return custom[v.index]?.trim() || v.example;
    }
  };
  return [...variables].sort((a, b) => a.index - b.index).map(value);
}

/** What the customer would see, for previews. */
export const renderTemplate = (body: string, values: string[]) =>
  body.replace(VAR_RE, (_, n) => values[Number(n) - 1] ?? `{{${n}}}`);
