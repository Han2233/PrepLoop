import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv as parseDotEnv, promisify } from 'node:util';
import { expect, it } from 'vitest';
import { parseEnv, requireAuthSettings } from '../src/server/env';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./setup-local.mjs', import.meta.url));
const example = new URL('../.env.example', import.meta.url);

it('sets up an independent checkout with registration and leaves existing settings intact', async ({
  onTestFinished,
}) => {
  async function checkout() {
    const dir = await mkdtemp(join(tmpdir(), 'preploop-setup-'));
    onTestFinished(() => rm(dir, { recursive: true, force: true }));
    await copyFile(example, join(dir, '.env.example'));
    const { stdout } = await run(process.execPath, [script], { cwd: dir });
    const contents = await readFile(join(dir, '.env.local'), 'utf8');
    const env = parseEnv({ ...parseDotEnv(contents), NODE_ENV: 'production' });
    const { secret, allowSignUp } = requireAuthSettings(env);
    expect(allowSignUp).toBe(true);
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    expect(stdout).not.toContain(secret);
    expect(env.AI_PROVIDER).toBe('fake');
    expect(env.DEEPSEEK_API_KEY).toBe('');
    expect(env.SPEECH_PROVIDER).toBe('fake');
    expect(env.REVIEW_ADVANCE_ENABLED).toBe('false');
    expect(env.LESSON_INDEPENDENT_CHECK).toBe('false');
    expect(env.LESSON_CLAIM_CHECK).toBe('false');
    expect(env.LESSON_AUDIT_SHADOW).toBe('off');
    expect(env.PUBLIC_LESSON_DIGESTS).toBe('');
    return { dir, secret, contents };
  }
  const first = await checkout();
  expect((await checkout()).secret).not.toBe(first.secret);
  const custom = first.contents.replace('AUTH_ALLOW_SIGNUP=true', 'AUTH_ALLOW_SIGNUP=false');
  await writeFile(join(first.dir, '.env.local'), custom);
  await run(process.execPath, [script], { cwd: first.dir });
  expect(await readFile(join(first.dir, '.env.local'), 'utf8')).toBe(custom);
});
