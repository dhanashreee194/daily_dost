import { z } from 'zod';
import { DEFAULT_STAGES } from './entities';

/**
 * A16 · Per-tenant configuration.
 *
 * Stages used to be a zod enum compiled into all three clients, so "add a stage" meant a release
 * on web, desktop and mobile. They are data now: the server validates a lead's stage against this
 * list, and clients render whatever the list says.
 *
 * Everything here has a default, so a tenant row with `{}` is valid and existing tenants keep
 * working. Clients cache the resolved settings locally and fall back to the defaults offline.
 */

const name = z.string().trim().min(1).max(40);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');

export const workingHoursSchema = z.object({
  /** 0 = Sunday, matching Date#getDay. */
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: time,
  end: time,
});

/**
 * C18 · Who a lead that arrives on its own belongs to.
 *
 * `owner` keeps today's behaviour (the workspace owner picks it up). `round_robin` deals the
 * pool out in order. `by_source` looks the source up in `bySource` and falls back to the pool.
 * The pool is a list of user ids; a user who leaves is skipped rather than blocking the rota.
 */
export const assignmentSchema = z.object({
  mode: z.enum(['owner', 'round_robin', 'by_source']),
  /** user ids, in rota order; empty means "the workspace owner" */
  pool: z.array(z.string().uuid()).max(100),
  /** source name -> user id */
  bySource: z.record(z.string().uuid()),
  /** An inbound message from a number nobody knows: make a lead, or only log it. */
  unknownNumber: z.enum(['create_lead', 'ignore']),
});

export type Assignment = z.infer<typeof assignmentSchema>;

export const tenantSettingsSchema = z.object({
  stages: z.array(name).min(2).max(20),
  /** Must both be members of `stages`; they define what "open" means for Today and reports. */
  wonStage: name,
  lostStage: name,
  sources: z.array(name).max(40),
  tags: z.array(name).max(100),
  lostReasons: z.array(z.string().trim().min(1).max(80)).max(40),
  currency: z.string().length(3).toUpperCase(),
  timezone: z.string().min(1).max(60),
  /** ISO 3166-1 alpha-2, used to parse phone numbers typed without a country code (A14). */
  defaultRegion: z.string().regex(/^[A-Z]{2}$/),
  workingHours: workingHoursSchema,
  assignment: assignmentSchema,
  /** C16 · A contact who opted out never receives these again, whatever the template says. */
  marketingBlockedOnOptOut: z.boolean(),
  aiEnabled: z.boolean(),
  aiMonthlyQuota: z.number().int().min(0).max(100_000),
  offlineSessionDays: z.number().int().min(1).max(90),
});

export type TenantSettings = z.infer<typeof tenantSettingsSchema>;

export const DEFAULT_TENANT_SETTINGS: TenantSettings = {
  stages: [...DEFAULT_STAGES],
  wonStage: 'Won',
  lostStage: 'Lost',
  sources: ['WhatsApp', 'Website', 'Referral', 'Walk-in', 'Call'],
  tags: [],
  lostReasons: ['Price', 'Timing', 'Chose a competitor', 'No response', 'Not specified'],
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  defaultRegion: 'IN',
  workingHours: { days: [1, 2, 3, 4, 5, 6], start: '09:30', end: '18:30' },
  assignment: { mode: 'owner', pool: [], bySource: {}, unknownNumber: 'create_lead' },
  marketingBlockedOnOptOut: true,
  aiEnabled: true,
  aiMonthlyQuota: 500,
  offlineSessionDays: 14,
};

/** The patch an admin may send: any subset, each field still fully validated. */
export const tenantSettingsPatchSchema = tenantSettingsSchema.partial();

export interface SettingsProblem { path: string; message: string }

/**
 * Merge stored settings over the defaults. Unknown keys are kept (forward compatibility with a
 * newer client), invalid ones fall back to the default rather than breaking the whole workspace.
 */
export function resolveTenantSettings(stored: unknown): TenantSettings {
  const base = { ...DEFAULT_TENANT_SETTINGS, ...(stored && typeof stored === 'object' ? stored : {}) };
  const parsed = tenantSettingsSchema.safeParse(base);
  if (parsed.success) return withConsistentStages(parsed.data);
  // Field-by-field: one bad value must not throw away the rest of a tenant's configuration.
  const out: Record<string, unknown> = { ...DEFAULT_TENANT_SETTINGS };
  for (const [k, v] of Object.entries(base)) {
    const field = (tenantSettingsSchema.shape as Record<string, z.ZodTypeAny>)[k];
    if (!field) continue;
    const one = field.safeParse(v);
    if (one.success) out[k] = one.data;
  }
  return withConsistentStages(tenantSettingsSchema.parse(out));
}

/** wonStage/lostStage must exist in `stages`, or "open leads" silently counts everything. */
function withConsistentStages(s: TenantSettings): TenantSettings {
  const stages = [...s.stages];
  const won = stages.includes(s.wonStage) ? s.wonStage : stages[stages.length - 1];
  const lost = stages.includes(s.lostStage) ? s.lostStage : (stages.find((x) => x !== won) ?? won);
  return { ...s, stages, wonStage: won, lostStage: lost };
}

/** Stages that are neither won nor lost — what Today and the reports call "active". */
export const openStages = (s: TenantSettings) => s.stages.filter((x) => x !== s.wonStage && x !== s.lostStage);
export const isOpenStage = (s: TenantSettings, stage: string) => stage !== s.wonStage && stage !== s.lostStage;

/**
 * Validates a patch against the resulting settings, not just the field shapes: renaming a stage
 * that wonStage points at, or dropping a stage leads still sit in, has to be caught here.
 */
export function validateSettingsPatch(current: TenantSettings, patch: Partial<TenantSettings>, stagesInUse: string[] = []): SettingsProblem[] {
  const next = { ...current, ...patch };
  const problems: SettingsProblem[] = [];
  const shape = tenantSettingsPatchSchema.safeParse(patch);
  if (!shape.success) {
    for (const i of shape.error.issues) problems.push({ path: i.path.join('.'), message: i.message });
    return problems;
  }
  if (new Set(next.stages).size !== next.stages.length) problems.push({ path: 'stages', message: 'stage names must be unique' });
  if (!next.stages.includes(next.wonStage)) problems.push({ path: 'wonStage', message: `"${next.wonStage}" is not one of the stages` });
  if (!next.stages.includes(next.lostStage)) problems.push({ path: 'lostStage', message: `"${next.lostStage}" is not one of the stages` });
  if (next.wonStage === next.lostStage) problems.push({ path: 'lostStage', message: 'won and lost cannot be the same stage' });
  for (const stage of new Set(stagesInUse))
    if (!next.stages.includes(stage))
      problems.push({ path: 'stages', message: `"${stage}" still has leads in it — move them first, or keep the stage` });

  // C18 · A rota nobody is in, or a source rule pointing at nobody, silently sends every new
  // lead to the workspace owner. Say so at the point of configuring it instead.
  if (next.assignment.mode === 'round_robin' && next.assignment.pool.length === 0)
    problems.push({ path: 'assignment.pool', message: 'round-robin needs at least one person in the pool' });
  if (next.assignment.mode === 'by_source' && Object.keys(next.assignment.bySource).length === 0)
    problems.push({ path: 'assignment.bySource', message: 'by-source assignment needs at least one source mapped to a person' });
  for (const source of Object.keys(next.assignment.bySource))
    if (!next.sources.includes(source))
      problems.push({ path: 'assignment.bySource', message: `"${source}" is not one of this workspace's sources` });
  return problems;
}
