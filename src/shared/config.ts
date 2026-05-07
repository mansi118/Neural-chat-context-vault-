import { z } from 'zod';

const configSchema = z.object({
  port: z.coerce.number().int().default(8080),
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  logLevel: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  anthropicApiKey: z.string().min(1),
  models: z.object({
    sonnet: z.string().default('claude-sonnet-4-6'),
    haiku: z.string().default('claude-haiku-4-5-20251001'),
    opus: z.string().default('claude-opus-4-7'),
  }),
  convexUrl: z.string().url().optional(),
  convexServiceToken: z.string().optional(),
  tenantId: z.string().default('neuraledge'),
  userDailyTokenCap: z.coerce.number().int().default(200_000),
  contextCacheTtlSec: z.coerce.number().int().default(60),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return configSchema.parse({
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
    models: {
      sonnet: env.ANTHROPIC_SONNET_MODEL,
      haiku: env.ANTHROPIC_HAIKU_MODEL,
      opus: env.ANTHROPIC_OPUS_MODEL,
    },
    convexUrl: env.CONVEX_URL || undefined,
    convexServiceToken: env.CONVEX_SERVICE_TOKEN || undefined,
    tenantId: env.PALACE_TENANT_ID,
    userDailyTokenCap: env.USER_DAILY_TOKEN_CAP,
    contextCacheTtlSec: env.CONTEXT_CACHE_TTL_SECONDS,
  });
}
