import { z } from 'zod';

/**
 * Single source of truth for environment variables read by server code.
 * Add new variables here AND to .env.example. Never read process.env elsewhere.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1).optional(),
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3000'),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    AUTH_ALLOW_SIGNUP: z.enum(['true', 'false']).optional(),
    DEV_SEED_EMAIL: z.email().default('developer@example.test'),
    DEV_SEED_PASSWORD: z.string().min(8).max(128).optional(),
    FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
    STORAGE_DIR: z.string().min(1).default('./.data/storage'),
    MEDIA_MAX_UPLOAD_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(128 * 1024 * 1024),

    // LLM: DeepSeek only (ADR-0003). "fake" = deterministic offline adapter for dev & tests.
    LESSON_FORMAT: z.enum(['interactive', 'drill_card']).default('interactive'),
    REVIEW_ADVANCE_ENABLED: z.enum(['true', 'false']).default('false'),
    LESSON_AUDIT_SHADOW: z.enum(['off', 'tightened', 'grouped']).default('off'),
    LESSON_CLAIM_CHECK: z.enum(['true', 'false']).default('false'),
    LESSON_INDEPENDENT_CHECK: z.enum(['true', 'false']).default('false'),
    PUBLIC_LESSON_DIGESTS: z.string().default(''),
    AI_PROVIDER: z.enum(['fake', 'deepseek']).default('fake'),
    DEEPSEEK_API_KEY: z.string().optional(),
    DEEPSEEK_BASE_URL: z.url().default('https://api.deepseek.com'),
    DEEPSEEK_MODEL: z.string().min(1).default('deepseek-flash'),
    DEEPSEEK_REVIEW_MAX_TOKENS: z.coerce.number().int().positive().default(16384),
    DEEPSEEK_MATERIAL_MAX_TOKENS: z.coerce.number().int().positive().default(2048),

    // The speech setting selects ASR; production TTS is still pending.
    DASHSCOPE_WORKSPACE_ID: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/)
      .optional(),
    DASHSCOPE_API_KEY: z.string().min(1).optional(),
    AZURE_SPEECH_KEY: z.string().min(1).optional(),
    AZURE_SPEECH_REGION: z
      .string()
      .regex(/^[a-z][a-z0-9]*$/)
      .optional(),
    SPEECH_PROVIDER: z.enum(['fake', 'aliyun']).default('fake'),
  })
  .superRefine((env, ctx) => {
    if (env.SPEECH_PROVIDER === 'aliyun' && !env.DASHSCOPE_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['DASHSCOPE_API_KEY'],
        message: 'is required when SPEECH_PROVIDER=aliyun',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parse an env-like record. Pure; exported for tests. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment variables: ${issues}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Lazily parsed, cached environment. Lazy so that `next build` works without secrets. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

export function hasStandaloneDeepSeekKey(env: Env = getEnv()): boolean {
  return env.AI_PROVIDER === 'deepseek' && Boolean(env.DEEPSEEK_API_KEY?.trim());
}

export function isSignUpOpen(env: Env = getEnv()): boolean {
  return env.AUTH_ALLOW_SIGNUP === undefined
    ? env.NODE_ENV !== 'production'
    : env.AUTH_ALLOW_SIGNUP === 'true';
}

export function requireAuthSettings(env: Env = getEnv()) {
  if (!env.BETTER_AUTH_SECRET)
    throw new Error('Set BETTER_AUTH_SECRET in .env.local before using authentication.');
  return {
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    allowSignUp: isSignUpOpen(env),
  };
}

/** Throws a clear error when a required-at-use-time variable is missing. */
export function requireDatabaseUrl(env: Env = getEnv()): string {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local first.');
  }
  return env.DATABASE_URL;
}
