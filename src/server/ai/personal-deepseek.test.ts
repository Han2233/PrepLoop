import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, vi } from 'vitest';
import { z } from 'zod';
import * as environment from '../env';
import { deepseekKeys, jobs, llmCalls, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { readDeepSeekKey } from '../db/repositories/deepseek-keys';
import { readProject } from '../db/repositories/projects';
import { runNextJob } from '../jobs/worker';
import {
  personalDeepSeekKeySuffix,
  removePersonalDeepSeekKey,
  savePersonalDeepSeekKey,
} from '../services/deepseek-keys';
import {
  beginIntake,
  createIntakeHandler,
  intakeJobType,
  intakeStatus,
  retryIntake,
} from '../services/project-intake';
import { generateStructured, streamChat } from './index';

const aliceKey = 'fixture-personal-alice-1111';
const bobKey = 'fixture-personal-bob-2222';
const replacement = 'fixture-personal-replacement-3333';
const standaloneKey = 'fixture-standalone-4444';
const config = {
  BETTER_AUTH_SECRET: 'fixture-only-account-signing-secret-32',
  DEEPSEEK_BASE_URL: 'https://standalone.example.test',
  DEEPSEEK_API_KEY: standaloneKey,
};
const input = {
  purpose: 'smoke.json' as const,
  prompt: { id: 'unit', version: '1', template: 'Return the indicated flag.' },
  messages: [{ role: 'user' as const, content: 'ok?' }],
  schema: z.strictObject({ ok: z.boolean() }),
  example: { ok: true },
};
const accountsTest = databaseTest.extend('accounts', async ({ db }) => {
  const [alice, bob] = await db
    .insert(users)
    .values(
      ['alice', 'bob'].map((name) => ({
        email: name + '@example.test',
        displayName: name,
      })),
    )
    .returning({ id: users.id });
  return { alice: { db, ownerId: alice!.id }, bob: { db, ownerId: bob!.id } };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function provider(mode: 'fake' | 'deepseek' = 'deepseek') {
  vi.spyOn(environment, 'getEnv').mockReturnValue(
    environment.parseEnv({ ...config, AI_PROVIDER: mode }),
  );
  const calls: { url: string; token: string; verify: boolean; stream: boolean }[] = [];
  const failures = new Map<string, number>();
  const fetcher: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    const token = request.headers.get('authorization')?.slice('Bearer '.length) ?? '';
    const body = await request.json();
    const verify = body.max_tokens === 1;
    calls.push({ url: request.url, token, verify, stream: body.stream });
    const status = failures.get(token);
    if (status)
      return Response.json({ error: { message: 'provider echoed ' + token } }, { status });
    const model = 'fixture-model';
    if (body.stream) {
      const chunk = { model, choices: [{ delta: { content: 'hello' }, finish_reason: 'stop' }] };
      return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    const content = verify
      ? null
      : String(body.messages[0].content).split('Example JSON output:\n').at(-1);
    return Response.json({
      model,
      choices: [{ message: { content }, finish_reason: verify ? 'length' : 'stop' }],
    });
  };
  vi.stubGlobal('fetch', fetcher);
  return { calls, failures };
}

function streamText(stream: ReadableStream<string>) {
  return new Response(stream.pipeThrough(new TextEncoderStream())).text();
}

accountsTest(
  'concurrent website calls use only the signed-in account, across SDK stream and JSON entry points',
  async ({ db, accounts: { alice, bob } }) => {
    const { calls } = provider();
    await Promise.all([
      savePersonalDeepSeekKey(alice, aliceKey),
      savePersonalDeepSeekKey(bob, bobKey),
    ]);
    expect(await personalDeepSeekKeySuffix(alice)).toBe('1111');
    expect(await personalDeepSeekKeySuffix(bob)).toBe('2222');
    const stream = streamChat({ ...input, purpose: 'tutor.chat', ctx: bob });
    const [result, chat] = await Promise.all([
      generateStructured({ ...input, ctx: alice }),
      streamText(stream),
    ]);
    expect(result.output.ok).toBe(true);
    expect(chat).toBe('hello');
    expect(calls.filter((call) => !call.verify)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ token: aliceKey, stream: false }),
        expect.objectContaining({ token: bobKey, stream: true }),
      ]),
    );
    expect(calls.every((call) => call.url === 'https://api.deepseek.com/chat/completions')).toBe(
      true,
    );
    await generateStructured({ ...input, ctx: { evalRunId: 'fixture', recordCall() {} } });
    expect(calls.at(-1)).toMatchObject({
      token: standaloneKey,
      url: 'https://standalone.example.test/chat/completions',
    });
    const records = await db.select().from(llmCalls);
    expect(
      records
        .filter((r) => r.ownerId === alice.ownerId)
        .map((r) => r.purpose)
        .sort(),
    ).toEqual(['account.verify_key', 'smoke.json']);
    expect(
      records
        .filter((r) => r.ownerId === bob.ownerId)
        .map((r) => r.purpose)
        .sort(),
    ).toEqual(['account.verify_key', 'tutor.chat']);
    expect(
      records.find((r) => r.ownerId === alice.ownerId && r.purpose === 'account.verify_key')
        ?.params,
    ).toEqual({ thinking: 'disabled', maxTokens: 1, responseFormat: 'text' });
    expect(
      records.find((r) => r.ownerId === alice.ownerId && r.purpose === 'smoke.json')?.params,
    ).toEqual({
      thinking: 'enabled',
      reasoningEffort: 'low',
      maxTokens: 512,
      responseFormat: 'json_object',
    });
    expect(
      records.find((r) => r.ownerId === bob.ownerId && r.purpose === 'tutor.chat')?.params,
    ).toEqual({ thinking: 'enabled', reasoningEffort: 'low', responseFormat: 'text' });
    const stored = JSON.stringify([await db.select().from(deepseekKeys), records]);
    for (const secret of [aliceKey, bobKey, standaloneKey]) expect(stored).not.toContain(secret);
    const [cipher] = await db
      .select()
      .from(deepseekKeys)
      .where(eq(deepseekKeys.ownerId, alice.ownerId));
    await db
      .update(deepseekKeys)
      .set({ encryptedKey: cipher!.encryptedKey })
      .where(eq(deepseekKeys.ownerId, bob.ownerId));
    await expect(readDeepSeekKey(bob)).rejects.toMatchObject({ code: 'deepseek_key_unreadable' });
  },
);

accountsTest(
  'invalid changes preserve the saved key, failures stay private and removing one key never borrows another',
  async ({ db, accounts: { alice, bob } }) => {
    const { calls, failures } = provider();
    await expect(savePersonalDeepSeekKey(alice, 'too short')).rejects.toMatchObject({
      code: 'deepseek_key_format',
    });
    await expect(generateStructured({ ...input, ctx: bob })).rejects.toMatchObject({
      code: 'deepseek_key_required',
    });
    expect(calls).toHaveLength(0);
    await savePersonalDeepSeekKey(alice, aliceKey);
    await savePersonalDeepSeekKey(bob, bobKey);
    for (const [status, code] of [
      [401, 'deepseek_key_rejected'],
      [402, 'deepseek_balance'],
      [503, 'deepseek_key_unavailable'],
    ] as const) {
      failures.set(replacement, status);
      await expect(savePersonalDeepSeekKey(alice, replacement)).rejects.toMatchObject({ code });
      expect(await readDeepSeekKey(alice)).toBe(aliceKey);
    }
    failures.set(aliceKey, 401);
    await expect(generateStructured({ ...input, ctx: alice })).rejects.toMatchObject({
      code: 'deepseek_key_rejected',
    });
    await expect(streamText(streamChat({ ...input, ctx: alice }))).rejects.toMatchObject({
      code: 'deepseek_key_rejected',
    });
    expect(JSON.stringify(await db.select().from(llmCalls))).not.toContain(replacement);
    await removePersonalDeepSeekKey(alice);
    const count = calls.length;
    await expect(streamText(streamChat({ ...input, ctx: alice }))).rejects.toMatchObject({
      code: 'deepseek_key_required',
    });
    expect(calls).toHaveLength(count);
    expect(await personalDeepSeekKeySuffix(alice)).toBeNull();
    expect(await readDeepSeekKey(bob)).toBe(bobKey);
  },
);

accountsTest(
  'a queued preparation reads the current key at execution and can resume after removal',
  async ({ db, accounts: { alice } }) => {
    const { calls } = provider();
    const id = randomUUID();
    await expect(beginIntake(alice, id, { goal: '准备后端开发面试' })).rejects.toMatchObject({
      code: 'deepseek_key_required',
    });
    expect(await readProject(alice, id)).toBeUndefined();
    await savePersonalDeepSeekKey(alice, aliceKey);
    await beginIntake(alice, id, { goal: '准备后端开发面试' });
    await removePersonalDeepSeekKey(alice);
    const handlers = new Map([[intakeJobType, createIntakeHandler()]]);
    await runNextJob(db, 'fixture', handlers);
    expect(await intakeStatus(alice, id)).toMatchObject({
      status: 'failed',
      lastError: 'deepseek_key_required',
    });
    expect(calls.filter((call) => !call.verify)).toHaveLength(0);
    await savePersonalDeepSeekKey(alice, replacement);
    await retryIntake(alice, id);
    await runNextJob(db, 'fixture', handlers);
    expect(await intakeStatus(alice, id)).toMatchObject({ status: 'succeeded' });
    expect(calls.filter((call) => !call.verify).map((call) => call.token)).toEqual([
      replacement,
      replacement,
    ]);
    const persisted = JSON.stringify(await db.select().from(jobs));
    expect(persisted).not.toContain(aliceKey);
    expect(persisted).not.toContain(replacement);
  },
);

accountsTest(
  'removing a key in another tab wins over an earlier in-flight verification',
  async ({ accounts: { alice } }) => {
    provider();
    await savePersonalDeepSeekKey(alice, aliceKey);
    const verifying = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const upstream = globalThis.fetch;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      verifying.resolve();
      await resume.promise;
      return upstream(...args);
    });
    const pending = savePersonalDeepSeekKey(alice, replacement);
    await verifying.promise;
    await removePersonalDeepSeekKey(alice);
    resume.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'conflict' });
    expect(await readDeepSeekKey(alice)).toBeNull();
  },
);

accountsTest(
  'offline demo is free of outbound calls until the owner supplies a key',
  async ({ accounts: { alice, bob } }) => {
    const { calls } = provider('fake');
    expect((await generateStructured({ ...input, ctx: alice })).responseModel).toBe('fake');
    expect(calls).toHaveLength(0);
    await savePersonalDeepSeekKey(alice, aliceKey);
    expect((await generateStructured({ ...input, ctx: alice })).responseModel).toBe(
      'fixture-model',
    );
    expect((await generateStructured({ ...input, ctx: bob })).responseModel).toBe('fake');
    expect(calls.map((call) => call.token)).toEqual([aliceKey, aliceKey]);
  },
);

accountsTest(
  'a stream balance failure pauses that key only and explicit revalidation can restore it',
  async ({ accounts: { alice, bob } }) => {
    const { calls, failures } = provider();
    await savePersonalDeepSeekKey(alice, aliceKey);
    await savePersonalDeepSeekKey(bob, bobKey);
    failures.set(aliceKey, 402);
    await expect(
      streamText(streamChat({ ...input, ctx: alice, purpose: 'tutor.chat' })),
    ).rejects.toMatchObject({ code: 'deepseek_balance' });
    failures.delete(aliceKey);
    const count = calls.length;
    await expect(generateStructured({ ...input, ctx: alice })).rejects.toMatchObject({
      code: 'deepseek_balance',
    });
    expect(calls).toHaveLength(count);
    await expect(generateStructured({ ...input, ctx: bob })).resolves.toMatchObject({
      output: { ok: true },
    });
    await savePersonalDeepSeekKey(alice, aliceKey);
    await expect(generateStructured({ ...input, ctx: alice })).resolves.toMatchObject({
      output: { ok: true },
    });
  },
);
