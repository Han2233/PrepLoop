import { expect, it } from 'vitest';
import { lessonPairs } from './lesson-pairs';

const input = 'b'.repeat(64);
const sources = 'c'.repeat(64);
const before = {
  input,
  sources,
  version: 'before',
  rep: 0,
  status: 'done',
  elapsedMs: 500,
  firstReviewedMs: 300,
  costUsd: 1,
  holdout: false,
};
const after = { ...before, version: 'after', elapsedMs: 400, firstReviewedMs: 200 };
const check = { caseId: input, rep: 0, verdict: 'pass', expected: 'block', mode: 'review' };
const trial = (courses: unknown[], checks: unknown[] = []) => lessonPairs({ courses, checks });

it('retains failed and unpriced attempts without awarding a fast delivery', () => {
  const { courses } = trial([
    before,
    after,
    { ...before, rep: 1, status: 'timeout', elapsedMs: 360000, firstReviewedMs: null },
    { ...after, rep: 1, status: 'failed', elapsedMs: 30, firstReviewedMs: null, costUsd: null },
    { ...before, input: sources, holdout: true, status: 'failed' },
  ]);
  expect(courses.main.before).toMatchObject({
    attempts: 2,
    timeout: 1,
    delivered: 1,
    knownCostUsd: 2,
    totalCostUsd: 2,
    unitCostUsd: 2,
    elapsedMs: { p50: 500 },
    firstReviewedMs: { count: 1, p50: 300 },
  });
  expect(courses.main.after).toMatchObject({
    attempts: 2,
    failed: 1,
    delivered: 1,
    within100s: 1,
    knownCostUsd: 1,
    totalCostUsd: null,
    unitCostUsd: null,
    unpriced: 1,
  });
  expect(courses.main.paired).toMatchObject({
    matched: 2,
    bothDone: 1,
    neitherDone: 1,
    elapsedMs: { delta: { p50: -100 } },
    firstReviewedMs: { before: { count: 1 } },
    bothPriced: 1,
  });
  expect(courses.holdout.before).toMatchObject({
    attempts: 1,
    delivered: 0,
    failed: 1,
    elapsedMs: { p50: null },
    unitCostUsd: null,
  });
  expect(courses.holdout.paired).toMatchObject({ missingAfter: 1, bothDone: 0 });
});

it('isolates changed sources, partial runs, gaps and duplicate identities from clean pairs', () => {
  const { before: old, paired } = trial([
    before,
    { ...before, input: input.toUpperCase(), sources: input },
    after,
    { ...before, rep: 1 },
    { ...after, rep: 1, sources: input },
    { ...before, rep: 3 },
    { ...after, rep: 3, status: 'failed' },
    { ...after, rep: 4 },
    { ...before, rep: 5, status: 'timeout' },
    { ...after, rep: 5 },
  ]).courses.main;
  expect(old).toMatchObject({
    duplicateKeys: 1,
    duplicateRows: 2,
    attempts: 3,
    totalCostUsd: null,
    knownCostUsd: 3,
  });
  expect(paired).toMatchObject({
    ambiguous: 1,
    sourceMismatch: 1,
    missingBefore: 1,
    skippedReps: 1,
    matched: 2,
    onlyBeforeDone: 1,
    onlyAfterDone: 1,
    bothDone: 0,
    elapsedMs: { after: { count: 0, p50: null } },
  });
});

it('uses paired deltas and counts inputs separately from repeated timings', () => {
  const series = [10, 100, 50].flatMap((elapsedMs, rep) => [
    { ...before, rep, elapsedMs, firstReviewedMs: null },
    { ...after, rep, elapsedMs: [40, 50, 100][rep], firstReviewedMs: null },
  ]);
  const report = trial(series).courses.main;
  expect(report.before.elapsedMs).toEqual({ count: 3, p50: 50, p90: 100, p95: 100 });
  expect(report.paired).toMatchObject({
    distinctInputs: 1,
    bothDone: 3,
    elapsedMs: { delta: { p50: 30 } },
    firstReviewedMs: { delta: { count: 0, p50: null } },
  });
  expect(trial(series.slice(0, 4)).courses.main.before.elapsedMs.p50).toBe(55);
});

it('counts whole-draft errors only on labelled valid verdicts, reporting failures and blanks', () => {
  const extra = 'd'.repeat(64);
  const checks = trial(
    [],
    [
      check,
      { ...check, mode: 'independent', verdict: 'block' },
      { ...check, mode: 'evidence', verdict: 'block' },
      { ...check, caseId: extra, expected: 'pass', verdict: 'block' },
      { ...check, caseId: extra, expected: 'pass', mode: 'independent', verdict: 'failed' },
      { ...check, caseId: extra, expected: 'pass', mode: 'evidence', verdict: 'pass' },
      { ...check, rep: 1, expected: null, verdict: 'block' },
      { ...check, rep: 1, mode: 'independent', expected: null },
      { ...check, rep: 1, mode: 'evidence', expected: null },
      { ...check, caseId: sources, expected: null },
    ],
  ).checks;
  expect(checks.review).toMatchObject({
    distinctCases: 3,
    attempts: 4,
    unlabelled: 2,
    missedBlocks: 1,
    falseBlocks: 1,
    missRate: 1,
    falseBlockRate: 1,
  });
  expect(checks.independent).toMatchObject({
    failed: 1,
    missedBlocks: 0,
    missRate: 0,
    falseBlockRate: null,
  });
  expect(checks.paired).toMatchObject({
    complete: 2,
    scorable: 1,
    missing: 1,
    failed: 1,
    unlabelled: 1,
    review: { attempts: 1, falseBlockRate: null },
    evidence: { missRate: 0 },
  });
});

it('does not silently pick the better duplicate verdict', () => {
  const checks = trial(
    [],
    [
      check,
      { ...check, verdict: 'block' },
      { ...check, mode: 'independent' },
      { ...check, mode: 'evidence' },
    ],
  ).checks;
  expect(checks.review).toMatchObject({
    duplicateKeys: 1,
    duplicateRows: 2,
    attempts: 0,
    missRate: null,
  });
  expect(checks.paired).toMatchObject({ ambiguous: 1, complete: 0, scorable: 0 });
  expect(JSON.stringify(checks)).not.toContain(input);
});

it('compares unlabelled verdicts without inferring correctness or reporting an empty bill as free', () => {
  const checks = ['review', 'independent', 'evidence'].flatMap((mode) => [
    { ...check, mode, expected: null },
    { ...check, mode, expected: null, rep: 1, verdict: 'block' },
    { ...check, mode, expected: null, rep: 2, verdict: mode === 'review' ? 'block' : 'pass' },
  ]);
  const result = trial([], checks);
  expect(result.checks.paired).toMatchObject({
    complete: 3,
    distinctCases: 1,
    unanimousPass: 1,
    unanimousBlock: 1,
    disagreed: 1,
    scorable: 0,
    evidence: { missRate: null, falseBlockRate: null },
  });
  expect(result.courses.main.before.totalCostUsd).toBeNull();
  expect(result.courses.main.paired.pricedCostUsd).toBeNull();
  const free = trial([
    { ...before, costUsd: 0, firstReviewedMs: 0 },
    { ...after, costUsd: 0, firstReviewedMs: 0 },
  ]);
  expect(free.courses.main.paired).toMatchObject({
    firstReviewedMs: { delta: { p50: 0 } },
    pricedCostUsd: { before: 0, after: 0 },
  });
});

it('rejects identifying fields, impossible measurements and contradictory assignments', () => {
  for (const row of [
    { ...before, title: 'unwanted' },
    { ...before, rep: -1 },
    { ...before, input: input.slice(1) },
    { ...before, sources: 'private' },
    { ...before, firstReviewedMs: 501 },
    { ...before, costUsd: -1 },
  ])
    expect(() => trial([row])).toThrow();
  expect(() => trial([before, { ...after, holdout: true }])).toThrow();
  expect(() => trial([], [check, { ...check, rep: 1, expected: 'pass' }])).toThrow();
  expect(() => trial([], [{ ...check, prompt: 'unwanted' }])).toThrow();
  expect(() => lessonPairs({ courses: [], checks: [], comment: 'unwanted' })).toThrow();
});

it('separates recall and observed transfer while charging unopened preparation and failed tasks', () => {
  const practice = {
    recall: true,
    variation: false,
    submitted: true,
    transferPassed: null,
    extraCostUsd: 0,
    preparedUnopened: false,
  };
  const { after: stats, paired } = trial([
    { ...before, interruption: 'network' },
    { ...after, practice, interruption: 'none' },
    { ...before, rep: 1, interruption: 'none' },
    {
      ...after,
      rep: 1,
      interruption: 'none',
      practice: { ...practice, variation: true, transferPassed: false, extraCostUsd: 1 },
    },
    { ...after, rep: 2, practice: { ...practice, submitted: false, preparedUnopened: true } },
    {
      ...after,
      rep: 3,
      status: 'failed',
      practice: { ...practice, recall: false, submitted: false },
    },
  ]).courses.main;
  expect(stats.practice).toMatchObject({
    recall: 3,
    variation: 1,
    submitted: 2,
    unopened: 1,
    passed: 0,
    tested: 1,
    costPerUsableUsd: 5 / 3,
  });
  expect(paired.withoutProviderInterruptions).toEqual({
    classified: 2,
    matched: 1,
    beforeDone: 1,
    afterDone: 1,
  });
  expect(trial([after]).courses.main.after.practice.costPerUsableUsd).toBeNull();
  expect(() => trial([{ ...after, practice: { ...practice, transferPassed: true } }])).toThrow();
});
