import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { generationConfig } from '../src/server/ai/config';
import { aiHealth } from './ai-health';

async function fixture(logs: unknown[]) {
  const folder = await mkdtemp(join(tmpdir(), 'preploop-private-case-'));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return Promise.all(
    logs.map(async (log, i) => {
      const file = join(folder, i + '.json');
      await writeFile(
        file,
        typeof log === 'string' ? log : JSON.stringify({ calls: log, result: 'private answer' }),
      );
      return file;
    }),
  );
}

const call = {
  purpose: 'interview.question',
  status: 'succeeded',
  attempt: 1,
  latencyMs: 10,
  provider: 'deepseek',
  costUsd: 0.000000001,
  errorCode: null,
  outputTokens: 50,
  reasoningTokens: 20,
  cacheHitInputTokens: 20,
  cacheMissInputTokens: 120,
};

it('counts actual attempts including retries, isolates the candidate simulator and keeps partial usage', async () => {
  const files = await fixture([
    [
      { ...call, status: 'failed', errorCode: 'invalid_schema', latencyMs: 300 },
      { ...call, attempt: 2, relatedId: 'private id', promptRef: 'private prompt' },
    ],
    [
      { ...call, purpose: 'smoke.json', latencyMs: 200, costUsd: 0.000000002 },
      {
        ...call,
        purpose: 'lesson.audit',
        latencyMs: 120,
        status: 'cancelled',
        errorCode: 'cancelled',
        costUsd: null,
        reasoningTokens: null,
      },
    ],
  ]);
  const report = await aiHealth(files);
  expect(report.files).toBe(2);
  expect(report.callsWithoutInvocationId).toBe(4);
  expect(report.total).toMatchObject({
    calls: 4,
    succeeded: 2,
    failed: 1,
    cancelled: 1,
    retries: 1,
    p50Ms: 120,
    p95Ms: 300,
    knownCostUsd: 0.000000004,
    unknownCostCalls: 1,
    errors: { invalid_schema: 1, cancelled: 1 },
    tokens: {
      cacheHitInputTokens: 80,
      cacheMissInputTokens: 480,
      outputTokens: 200,
      reasoningTokens: 60,
    },
    unknownTokenCalls: { reasoningTokens: 1, outputTokens: 0 },
  });
  expect(report.product.calls).toBe(3);
  expect(report.byPurpose['interview.question']).toMatchObject({
    calls: 2,
    retries: 1,
    p50Ms: 10,
    p95Ms: 300,
  });
  expect(report.coveredPurposes).toEqual(['interview.question', 'lesson.audit', 'smoke.json']);
  expect(report.configuredPurposes).toEqual(Object.keys(generationConfig).sort());
  expect(report.uncoveredPurposes).toContain('tutor.chat');
  expect(report.uncoveredProductPurposes).not.toContain('review.direct_baseline');
  expect(report.uncoveredProductPurposes).not.toContain('smoke.json');
  expect(report.withoutSuccess).toContain('lesson.audit');
  expect(JSON.stringify(report)).not.toContain('private');
});

it('uses nearest rank and separates missing measurements from genuine zeros', async () => {
  const calls = Array.from({ length: 20 }, (_, i) => ({
    ...call,
    latencyMs: 19 - i,
    costUsd: i === 0 ? 0 : undefined,
    outputTokens: undefined,
  }));
  const report = await aiHealth(await fixture([calls]));
  expect(report.total).toMatchObject({
    p50Ms: 9,
    p95Ms: 18,
    knownCostUsd: 0,
    unknownCostCalls: 19,
    unknownTokenCalls: { outputTokens: 20 },
  });
  const empty = await aiHealth(await fixture([[]]));
  expect(empty.total).toMatchObject({ calls: 0, p50Ms: null, p95Ms: null });
  expect(empty.uncoveredPurposes).toEqual(empty.configuredPurposes);
});

it.each([
  { purpose: 'private' },
  { status: 'private' },
  { latencyMs: -1 },
  { latencyMs: undefined },
  { attempt: 0 },
  { attempt: undefined },
  { costUsd: -1 },
  { outputTokens: 0.5 },
  { status: 'failed', errorCode: 'private' },
  { errorCode: 'provider_error' },
])('rejects invalid records without echoing their contents %o', async (patch) => {
  const files = await fixture([[call, { ...call, ...patch }]]);
  await expect(aiHealth(files)).rejects.toThrow(/^第 1 份记录的 calls\[1\] 格式错误。$/);
});

it('fails atomically with a safe index for missing, malformed and non-trial inputs', async () => {
  const [file, broken, unrelated] = await fixture([[call], 'private', '{"private": 0}']);
  await expect(aiHealth([])).rejects.toThrow('至少');
  for (const input of [broken!, unrelated!, file! + '-missing']) {
    await expect(aiHealth([file!, input])).rejects.toThrow(
      /^第 2 份记录无法读取或缺少有效的 calls 数组。$/,
    );
  }
});

it('rejects aliases, copied arrays, overlapping invocation identifiers and mixed providers', async () => {
  const [a, b, c, d] = await fixture([
    [call],
    [{ ...call, private: 'private' }],
    [{ ...call, invocationId: 'run-1' }],
    [
      { ...call, purpose: 'lesson.generate' },
      { ...call, invocationId: 'run-1', latencyMs: 22 },
    ],
  ]);
  for (const files of [
    [a!, a!],
    [a!, b!],
    [c!, d!],
  ])
    await expect(aiHealth(files)).rejects.toThrow('重复');
  await expect(aiHealth(await fixture([[call, { ...call, provider: 'fake' }]]))).rejects.toThrow(
    '混合',
  );
});

it('accepts separate attempts of one request and reports identity coverage across files', async () => {
  const first = { ...call, invocationId: 'run-1', status: 'failed', errorCode: 'invalid_json' };
  const second = { ...call, invocationId: 'run-1', attempt: 2 };
  const report = await aiHealth(await fixture([[first], [second]]));
  expect(report.total).toMatchObject({ calls: 2, succeeded: 1, failed: 1, retries: 1 });
  expect(report.callsWithoutInvocationId).toBe(0);
  await expect(aiHealth(await fixture([[first, second, second]]))).rejects.toThrow('重复');
});
