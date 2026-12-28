import { describe, expect, it } from 'vitest';
import {
  hasStandaloneDeepSeekKey,
  isSignUpOpen,
  parseEnv,
  requireAuthSettings,
  requireDatabaseUrl,
} from './env';

describe('parseEnv', () => {
  it('accepts the blank optional model key from .env.example in fake mode', () => {
    expect(parseEnv({ AI_PROVIDER: 'fake', DEEPSEEK_API_KEY: '' }).AI_PROVIDER).toBe('fake');
  });

  it('applies defaults for optional variables', () => {
    const env = parseEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.LESSON_FORMAT).toBe('interactive');
    expect(env.LESSON_INDEPENDENT_CHECK).toBe('false');
    expect(env.LESSON_CLAIM_CHECK).toBe('false');
    expect(env.LESSON_AUDIT_SHADOW).toBe('off');
    expect(env.REVIEW_ADVANCE_ENABLED).toBe('false');
    expect(env.PUBLIC_LESSON_DIGESTS).toBe('');
    expect(env.AI_PROVIDER).toBe('fake');
    expect(env.DEEPSEEK_BASE_URL).toBe('https://api.deepseek.com');
    expect(env.DEEPSEEK_MODEL).toBe('deepseek-flash');
    expect(env.DEEPSEEK_REVIEW_MAX_TOKENS).toBe(16384);
    expect(env.DEEPSEEK_MATERIAL_MAX_TOKENS).toBe(2048);
    expect(env.STORAGE_DIR).toBe('./.data/storage');
    expect(env.MEDIA_MAX_UPLOAD_BYTES).toBe(134217728);
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('rejects invalid review material budgets', () => {
    for (const limit of ['0', '2.5', 'unbounded']) {
      expect(() => parseEnv({ DEEPSEEK_MATERIAL_MAX_TOKENS: limit })).toThrow(
        /DEEPSEEK_MATERIAL_MAX_TOKENS/,
      );
    }
  });

  it('accepts a positive integer media limit and rejects invalid limits', () => {
    expect(parseEnv({ MEDIA_MAX_UPLOAD_BYTES: '1024' }).MEDIA_MAX_UPLOAD_BYTES).toBe(1024);
    for (const value of ['0', '-1', '1.5', 'unlimited', '9007199254740992']) {
      expect(() => parseEnv({ MEDIA_MAX_UPLOAD_BYTES: value })).toThrow(/MEDIA_MAX_UPLOAD_BYTES/);
    }
  });

  it('accepts interactive or drill_card lesson formats and rejects unknown values', () => {
    expect(parseEnv({ LESSON_FORMAT: 'interactive' }).LESSON_FORMAT).toBe('interactive');
    expect(parseEnv({ LESSON_FORMAT: 'drill_card' }).LESSON_FORMAT).toBe('drill_card');
    expect(() => parseEnv({ LESSON_FORMAT: 'slides' })).toThrow(/LESSON_FORMAT/);
  });

  it('rejects unknown provider values with a readable message', () => {
    expect(() => parseEnv({ AI_PROVIDER: 'openai' })).toThrow(/AI_PROVIDER/);
  });

  it('runs the website with personal DeepSeek keys and no process API key', () => {
    expect(parseEnv({ AI_PROVIDER: 'deepseek' }).DEEPSEEK_API_KEY).toBeUndefined();
    expect(hasStandaloneDeepSeekKey(parseEnv({ AI_PROVIDER: 'deepseek' }))).toBe(false);
    expect(
      hasStandaloneDeepSeekKey(
        parseEnv({ AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'fixture-standalone' }),
      ),
    ).toBe(true);
  });
});

describe('authentication settings', () => {
  it('requires a configured signing secret only when authentication is used', () => {
    expect(() => requireAuthSettings(parseEnv({}))).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('opens local registration by default and respects an explicit deployment setting', () => {
    expect(isSignUpOpen(parseEnv({}))).toBe(true);
    expect(isSignUpOpen(parseEnv({ NODE_ENV: 'production' }))).toBe(false);
    expect(isSignUpOpen(parseEnv({ NODE_ENV: 'production', AUTH_ALLOW_SIGNUP: 'true' }))).toBe(
      true,
    );
    expect(isSignUpOpen(parseEnv({ AUTH_ALLOW_SIGNUP: 'false' }))).toBe(false);
  });

  it('accepts a local HTTP origin and rejects non-HTTP origins', () => {
    expect(parseEnv({ BETTER_AUTH_URL: 'http://localhost:3000' }).BETTER_AUTH_URL).toBe(
      'http://localhost:3000',
    );
    expect(() => parseEnv({ BETTER_AUTH_URL: 'ftp://example.test' })).toThrow(/BETTER_AUTH_URL/);
  });
});

describe('requireDatabaseUrl', () => {
  it('throws when DATABASE_URL is missing', () => {
    expect(() => requireDatabaseUrl(parseEnv({}))).toThrow(/DATABASE_URL/);
  });

  it('returns the configured url', () => {
    const env = parseEnv({ DATABASE_URL: 'postgres://u:p@localhost:5432/db' });
    expect(requireDatabaseUrl(env)).toBe('postgres://u:p@localhost:5432/db');
  });
});
