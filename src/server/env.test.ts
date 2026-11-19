import { describe, expect, it } from 'vitest';
import { parseEnv, requireDatabaseUrl } from './env';

describe('parseEnv', () => {
  it('applies defaults for optional variables', () => {
    const env = parseEnv({});
    expect(env.NODE_ENV).toBe('development');
    expect(env.AI_PROVIDER).toBe('fake');
    expect(env.DEEPSEEK_BASE_URL).toBe('https://api.deepseek.com');
    expect(env.DEEPSEEK_MODEL).toBe('deepseek-flash');
    expect(env.STORAGE_DIR).toBe('./.data/storage');
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('rejects unknown provider values with a readable message', () => {
    expect(() => parseEnv({ AI_PROVIDER: 'openai' })).toThrow(/AI_PROVIDER/);
  });

  it('requires an API key when DeepSeek is selected', () => {
    expect(() => parseEnv({ AI_PROVIDER: 'deepseek' })).toThrow(/DEEPSEEK_API_KEY/);
    expect(parseEnv({ AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'sk-test' }).AI_PROVIDER).toBe(
      'deepseek',
    );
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
