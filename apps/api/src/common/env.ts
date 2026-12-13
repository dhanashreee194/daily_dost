import { z } from 'zod';

/**
 * A2 · One schema for every environment variable the API reads. Boot fails loudly and names the
 * variable, instead of a 500 three hours later when the first WhatsApp webhook arrives.
 * Anything added to `process.env` elsewhere belongs here too — see the drift test in env.test.ts.
 */
const hex64 = z.string().regex(/^[0-9a-f]{64}$/i, 'must be 64 hex characters (32 bytes)');
const secret = z.string().min(16, 'must be at least 16 characters');
const redisUrl = z.string().url().refine(
  (value) => ['redis:', 'rediss:'].includes(new URL(value).protocol),
  'must use redis:// or rediss://',
);

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  SENTRY_DSN: z.preprocess((value) => value === '' ? undefined : value, z.string().url().optional()),
  SENTRY_RELEASE: z.preprocess((value) => value === '' ? undefined : value, z.string().min(1).optional()),
  METRICS_TOKEN: z.preprocess((value) => value === '' ? undefined : value, z.string().min(32).optional()),

  // database
  DATABASE_URL: z.string().url(),
  DATABASE_ADMIN_URL: z.string().url().optional(),
  REDIS_URL: redisUrl,

  // auth
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  ENCRYPTION_KEY: hex64,
  OFFLINE_SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(14),

  // WhatsApp Cloud API
  WA_APP_SECRET: z.string().optional(),
  WA_VERIFY_TOKEN: z.string().optional(),
  WA_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v21.0'),

  // AI
  AI_PROVIDER: z.enum(['anthropic', 'none']).default('anthropic'),
  AI_MODEL: z.string().default('claude-sonnet-5-5'),
  ANTHROPIC_API_KEY: z.string().optional(),
})
  .superRefine((env, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (env.AI_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY)
      add('ANTHROPIC_API_KEY', 'required when AI_PROVIDER=anthropic (set AI_PROVIDER=none to disable AI)');
    if (env.NODE_ENV === 'production') {
      if (!env.SENTRY_DSN) add('SENTRY_DSN', 'required in production');
      if (!env.METRICS_TOKEN) add('METRICS_TOKEN', 'required in production to protect the metrics endpoint');
      if (!env.WA_APP_SECRET) add('WA_APP_SECRET', 'required in production: webhook signatures cannot be verified without it');
      if (!env.WA_VERIFY_TOKEN) add('WA_VERIFY_TOKEN', 'required in production: Meta cannot complete the webhook handshake');
      for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const)
        if (env[k].startsWith('change-me')) add(k, 'still the example value from .env.example');
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Validates process.env, or throws an Error listing every problem at once. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (parsed.success) return parsed.data;
  const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
  throw new Error(`Invalid environment (copy .env.example to .env and fill it in):\n${lines.join('\n')}`);
}
