import { z } from 'zod';

/**
 * Segment filter DSL. The AI segment builder must output this shape (validated with zod),
 * never SQL. The same evaluator runs on-device (offline) and server-side.
 */
export const SEGMENT_FIELDS = ['stage', 'temp', 'source', 'ownerId', 'valueMinor', 'tags', 'company', 'city', 'daysSinceContact'] as const;
export const SEGMENT_OPS = ['eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'contains'] as const;

export const conditionSchema = z.object({
  field: z.enum(SEGMENT_FIELDS),
  op: z.enum(SEGMENT_OPS),
  value: z.union([z.string(), z.number(), z.array(z.string())]),
});
export const segmentSchema = z.object({
  match: z.enum(['all', 'any']).default('all'),
  conditions: z.array(conditionSchema).min(1).max(12),
});
export type Condition = z.infer<typeof conditionSchema>;
export type Segment = z.infer<typeof segmentSchema>;

function test(c: Condition, row: Record<string, unknown>): boolean {
  const v = row[c.field];
  switch (c.op) {
    case 'eq': return v === c.value;
    case 'neq': return v !== c.value;
    case 'in': return Array.isArray(c.value) && c.value.includes(String(v));
    case 'gt': return Number(v) > Number(c.value);
    case 'gte': return Number(v) >= Number(c.value);
    case 'lt': return Number(v) < Number(c.value);
    case 'lte': return Number(v) <= Number(c.value);
    case 'contains':
      if (Array.isArray(v)) return v.includes(c.value as string);
      return typeof v === 'string' && v.toLowerCase().includes(String(c.value).toLowerCase());
  }
}

export function matchesSegment(seg: Segment, row: Record<string, unknown>): boolean {
  const results = seg.conditions.map((c) => test(c, row));
  return seg.match === 'all' ? results.every(Boolean) : results.some(Boolean);
}
