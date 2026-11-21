import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { generateReviewDraft } from '../../src/server/agents/reviewer';
import { FakeLLM } from '../../src/server/ai/fake';
import { createModelAdapter } from '../../src/server/ai/model';
import { readCases } from '../dataset';
import { frozenConfigSchema } from '../schemas/experiment';
import { checkpointed } from './checkpoint';
import { loadCalls, replay, runDirectory, withRunLock, type Condition } from './records';
import { runBatch } from './review';
import { loadSettings } from './settings';

const runtime = await loadSettings(process.cwd());
const cases = await readCases(join(process.cwd(), 'eval/data/scratch'), 'dev');
const frozen = frozenConfigSchema.parse({
  ...runtime.settings,
  experimentId: 'fixture',
  systemFingerprint: 'fake-v1',
  modelRelease: 'fixture',
  subsets: { followUpScenarioIds: [], learningCaseIds: [], secondReviewerCaseIds: [] },
});

function setup(llm = new FakeLLM()) {
  const root = mkdtempSync(join(tmpdir(), 'preploop-runner-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const runId = 'sample',
    dir = runDirectory(root, runId, false);
  const complete = vi.spyOn(llm, 'complete');
  const options = {
    dir,
    runId,
    seed: 23,
    pool: 'scratch' as const,
    conditions: ['direct_llm', 'review_pipeline'] satisfies Condition[],
    cases,
    runtime,
    provider: 'fake' as const,
    resume: false,
    generate: createModelAdapter(llm, runtime.settings.modelAlias).generateStructured,
  };
  return { options, complete };
}

it('completes adjacent balanced pairs, records each call and replays read-only', async () => {
  const { options, complete } = setup();
  const result = await runBatch(options);
  expect(result.summary).toEqual({ succeeded: 4, failed: 0, pending: 0, affectedCaseIds: [] });
  const [a, b, c, d] = result.outputs;
  expect(a!.caseId).toBe(b!.caseId);
  expect(c!.caseId).toBe(d!.caseId);
  expect(c!.condition).toBe(b!.condition);
  expect(a!.input).toEqual(b!.input);
  expect(a!.input).not.toHaveProperty('answerCategory');
  for (const row of result.outputs)
    if (row.condition === 'review_pipeline' && row.status === 'succeeded') {
      expect(row.result).toMatchObject({
        draft: [],
        verified: [],
        findings: [],
        retrieval: { method: 'bm25-v1' },
      });
    }
  const calls = loadCalls(options.dir);
  expect(calls).toHaveLength(6);
  for (const call of calls)
    expect(call).toMatchObject({
      evalRunId: 'sample',
      attempt: 1,
      status: 'succeeded',
      systemFingerprint: 'fake-v1',
      costUsd: 0,
    });
  const files = ['manifest.json', 'outputs.jsonl', 'calls.jsonl', 'failures.jsonl'];
  const snapshot = () => files.map((f) => readFileSync(join(options.dir, f), 'utf8'));
  const before = snapshot();
  expect(replay(options.dir)).toEqual(result);
  expect(await runBatch({ ...options, resume: true })).toEqual(result);
  expect(snapshot()).toEqual(before);
  expect(complete).toHaveBeenCalledTimes(6);
  await expect(runBatch(options)).rejects.toThrow('目录已存在');
});

it('finishes the in-flight condition on interruption and resumes without repeating it', async () => {
  const { options, complete } = setup(),
    stop = new AbortController();
  const dispatch = options.generate;
  const first = await runBatch({
    ...options,
    signal: stop.signal,
    generate: async (input) => {
      const result = await dispatch(input);
      stop.abort();
      return result;
    },
  });
  expect(first.summary).toMatchObject({ succeeded: 1, pending: 3 });
  const firstOutput = first.outputs[0];
  await expect(runBatch({ ...options, resume: true, seed: 42 })).rejects.toThrow('续跑');
  await expect(
    runBatch({
      ...options,
      resume: true,
      cases: cases.map((c) => ({ ...c, input: { ...c.input, answer: c.input.answer + '！' } })),
    }),
  ).rejects.toThrow('输入已变化');
  const restored = await runBatch({ ...options, resume: true });
  expect(restored.outputs[0]).toEqual(firstOutput);
  expect(restored.summary.succeeded).toBe(4);
  expect(complete).toHaveBeenCalledTimes(6);
});

it('keeps a failed condition as a terminal output with its own call attempts', async () => {
  const { options, complete } = setup(
    new FakeLLM({ 'review.direct_baseline': [{ content: 'bad' }, { content: 'bad' }] }),
  );
  const r = await runBatch({ ...options, cases: [cases[0]!] });
  expect(r.summary).toMatchObject({ succeeded: 1, failed: 1, pending: 0 });
  const failure = JSON.parse(readFileSync(join(options.dir, 'failures.jsonl'), 'utf8'));
  expect(failure).toMatchObject({
    caseId: cases[0]!.caseId,
    condition: 'direct_llm',
    reason: expect.stringContaining('invalid_json'),
  });
  expect(
    loadCalls(options.dir)
      .filter((c) => c.status === 'failed')
      .map((c) => c.attempt),
  ).toEqual([1, 2]);
  await runBatch({ ...options, cases: [cases[0]!], resume: true });
  expect(complete).toHaveBeenCalledTimes(4);
});

it('rejects mismatched frozen inputs before creating artifacts or calling a transport', async () => {
  const { options, complete } = setup();
  for (const overrides of [
    { knowledgeCardsHash: 'a'.repeat(64) },
    { gitCommit: 'a'.repeat(40) },
    { promptRefs: ['review.test@1#00000000'] },
    { modelAlias: 'other' },
    { generationParams: {} },
    { roleVersions: {} },
    { retrievalParams: { ...frozen.retrievalParams, limit: 0 } },
  ]) {
    await expect(
      runBatch({
        ...options,
        provider: 'deepseek',
        pool: 'formal',
        frozen: { ...frozen, ...overrides },
      }),
    ).rejects.toThrow('冻结配置不匹配');
  }
  expect(complete).not.toHaveBeenCalled();
  expect(existsSync(options.dir)).toBe(false);
});

it('stops before the next request on fingerprint drift and preserves affected cases on resume', async () => {
  const { options, complete } = setup();
  const original = FakeLLM.prototype.complete;
  complete.mockImplementation(async function (request, signal) {
    const frame = await original.call(new FakeLLM(), request, signal);
    return complete.mock.calls.length >= 4 ? { ...frame, systemFingerprint: null } : frame;
  });
  const official = { ...options, provider: 'deepseek' as const, pool: 'formal' as const, frozen };
  await expect(runBatch(official)).rejects.toThrow('指纹');
  expect(complete).toHaveBeenCalledTimes(4);
  const stopped = replay(options.dir);
  expect(stopped.manifest.endedAt).toBeTruthy();
  expect(stopped.summary.affectedCaseIds).toHaveLength(2);
  expect(stopped.outputs.at(-1)).toMatchObject({
    status: 'failed',
    reason: 'system_fingerprint_changed',
  });
  await expect(runBatch({ ...official, resume: true })).rejects.toThrow('指纹');
  expect(complete).toHaveBeenCalledTimes(4);
});

it('reuses a saved stage and reports an interrupted request with unknown outcome', async () => {
  const { options, complete } = setup();
  mkdirSync(options.dir, { recursive: true });
  const file = join(options.dir, '.checkpoint'),
    key = 'scratch/review_pipeline';
  const materials = {
    roleName: '测试',
    followUpIndex: 0,
    documents: { resume: null, jobDescription: null },
    questionUtteranceIds: [],
    answerUtteranceIds: [],
    dialogue: [],
    criteria: [],
    passages: [],
  };
  const generate = () =>
    generateReviewDraft(
      materials,
      { evalRunId: 'test', recordCall: vi.fn() },
      undefined,
      checkpointed(file, key, options.generate),
    );
  const one = await generate();
  expect(await generate()).toEqual(one);
  writeFileSync(file, JSON.stringify({ key, stages: {}, pending: 'review.generate' }));
  await expect(generate()).rejects.toThrow('interrupted_call_unknown');
  expect(complete).toHaveBeenCalledTimes(1);
});

it('admits only one live writer for a run', async () => {
  const { options } = setup();
  await withRunLock(options.dir, async () => {
    await expect(withRunLock(options.dir, async () => undefined)).rejects.toThrow('正在写入');
  });
  await expect(withRunLock(options.dir, async () => 1)).resolves.toBe(1);
});
