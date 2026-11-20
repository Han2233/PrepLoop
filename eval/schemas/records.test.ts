import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dataset } from '../dataset';
import { validateExperiments } from '../validate-experiments';
import { expect, it } from 'vitest';
import scratch from '../data/scratch/cases/dev/scratch-format-01.json';
import { annotationSchema, evalCaseSchema, hiddenFactSheetSchema } from './case';
import { frozenConfigSchema, runManifestSchema } from './experiment';

const frozen = {
  experimentId: 'scratch-fixture',
  gitCommit: 'a'.repeat(40),
  modelAlias: 'placeholder',
  systemFingerprint: 'test-fingerprint',
  modelRelease: 'test-release',
  generationParams: {
    'review.generate': {
      thinking: 'enabled',
      reasoningEffort: 'high',
      maxTokens: 1,
      responseFormat: 'json_object',
    },
  },
  promptRefs: ['test@1#1234abcd'],
  roleVersions: { backend: { roleConfigVersion: '1', rubricVersion: '1' } },
  knowledgeCardsHash: 'b'.repeat(64),
  retrievalParams: { method: 'bm25-v1', k1: 1.2, b: 0.75, limit: 5 },
  subsets: { followUpScenarioIds: [], learningCaseIds: [], secondReviewerCaseIds: [] },
};

const manifest = {
  runId: 'scratch',
  experimentId: 'fixture',
  frozenConfigId: null,
  gitCommit: 'a'.repeat(40),
  conditions: ['direct_llm'],
  seed: 1,
  startedAt: '2026-01-02T00:00:00Z',
  endedAt: null,
  caseIds: ['c'],
};

it('preserves original text and only allows candidate-facing fields inside the shared input', () => {
  const input = { ...scratch.input, answer: '  𠀀标记  ' };
  expect(
    evalCaseSchema.parse({ ...scratch, answerCategory: 'insufficient_context', input }).input
      .answer,
  ).toBe(input.answer);
  for (const label of ['answerCategory', 'hiddenFacts', 'annotation', 'questionFamily']) {
    expect(
      evalCaseSchema.safeParse({ ...scratch, input: { ...input, [label]: '占位' } }).success,
    ).toBe(false);
  }
  const utterance = { utteranceId: 'answer', speakerRole: 'candidate', text: '占位' };
  expect(
    evalCaseSchema.safeParse({ ...scratch, input: { ...input, context: [utterance] } }).success,
  ).toBe(false);
});

it('accepts an empty list of findings and checks the shape of gold evidence and fact identifiers', () => {
  const point = {
    pointId: 'p',
    expectedPoint: '占位',
    judgeable: false,
    evidence: [{ utteranceId: 'answer', charStart: 0, charEnd: 2, quote: '𠀀' }],
  };
  expect(annotationSchema.safeParse({ caseId: 'scratch', points: [] }).success).toBe(true);
  expect(annotationSchema.safeParse({ caseId: 'scratch', points: [point] }).success).toBe(true);
  expect(annotationSchema.safeParse({ caseId: 'scratch', points: [point, point] }).success).toBe(
    false,
  );
  expect(
    annotationSchema.safeParse({
      caseId: 'scratch',
      points: [{ ...point, evidence: [{ ...point.evidence[0], charEnd: 1 }] }],
    }).success,
  ).toBe(false);
  const fact = { factId: 'f', text: '调试占位' };
  expect(
    hiddenFactSheetSchema.safeParse({
      scenarioId: 's',
      caseId: 'c',
      unclearPoints: ['占位'],
      facts: [fact, fact],
    }).success,
  ).toBe(false);
});

it('requires the frozen model, prompts, role versions, retrieval and card hash', () => {
  expect(frozenConfigSchema.safeParse(frozen).success).toBe(true);
  for (const change of [
    { systemFingerprint: '' },
    { promptRefs: ['test@1'] },
    { knowledgeCardsHash: 'short' },
    { roleVersions: {} },
    { generationParams: {} },
    { gitCommit: 'abc' },
  ]) {
    expect(frozenConfigSchema.safeParse({ ...frozen, ...change }).success).toBe(false);
  }
});

it('allows an ongoing development run and validates timestamps, conditions and case uniqueness', () => {
  expect(runManifestSchema.safeParse(manifest).success).toBe(true);
  for (const change of [
    { endedAt: '2026-01-01T00:00:00Z' },
    { conditions: ['direct_llm', 'direct_llm'] },
    { conditions: ['unknown'] },
    { caseIds: [] },
    { caseIds: ['c', 'c'] },
  ]) {
    expect(runManifestSchema.safeParse({ ...manifest, ...change }).success).toBe(false);
  }
});

it('checks frozen subset, commit and case references for a formal manifest on disk', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-record-links-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const run = join(root, 'runs', 'formal', manifest.runId);
  await Promise.all([mkdir(join(root, 'frozen')), mkdir(run, { recursive: true })]);
  const { input, ...group } = evalCaseSchema.parse({ ...scratch, caseId: 'c' });
  const formal: Dataset = {
    cases: new Map([['c', { data: { ...group, input }, split: 'test' }]]),
    annotations: [],
    facts: new Map(),
    plan: { seed: 1, devPerRole: 0, testPerRole: 1, assignments: [{ ...group, split: 'test' }] },
  };
  const empty: Dataset = { cases: new Map(), annotations: [], facts: new Map() };
  const configFile = join(root, 'frozen', frozen.experimentId + '.json');
  const runFile = join(run, 'manifest.json');
  await writeFile(configFile, JSON.stringify(frozen));
  const valid = {
    ...manifest,
    experimentId: frozen.experimentId,
    frozenConfigId: frozen.experimentId,
  };
  await writeFile(runFile, JSON.stringify(valid));
  expect(await validateExperiments(root, formal, empty)).toEqual({ frozen: 1, manifests: 1 });
  for (const invalid of [
    { ...valid, gitCommit: 'c'.repeat(40) },
    { ...valid, frozenConfigId: null },
    { ...valid, caseIds: ['unlisted'] },
  ]) {
    await writeFile(runFile, JSON.stringify(invalid));
    await expect(validateExperiments(root, formal, empty)).rejects.toThrow();
  }
  await writeFile(runFile, JSON.stringify(valid));
  await writeFile(
    configFile,
    JSON.stringify({ ...frozen, subsets: { ...frozen.subsets, followUpScenarioIds: ['missing'] } }),
  );
  await expect(validateExperiments(root, formal, empty)).rejects.toThrow('未知测试场景');
});
