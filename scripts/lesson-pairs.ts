import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const digest = z
  .string()
  .regex(/^[a-f0-9]{64}$/i)
  .toLowerCase();
const rep = z.int().nonnegative();
const measurement = z.number().nonnegative();
const course = z
  .strictObject({
    input: digest,
    sources: digest,
    rep,
    version: z.enum(['before', 'after']),
    status: z.enum(['done', 'timeout', 'failed']),
    elapsedMs: measurement,
    firstReviewedMs: measurement.nullable(),
    costUsd: measurement.nullable(),
    holdout: z.boolean(),
    interruption: z.enum(['none', 'credential', 'network', 'other']).optional(),
    // Additional charges exclude those already present in costUsd.
    practice: z
      .strictObject({
        recall: z.boolean(),
        variation: z.boolean(),
        submitted: z.boolean(),
        transferPassed: z.boolean().nullable(),
        extraCostUsd: measurement.nullable(),
        preparedUnopened: z.boolean(),
      })
      .optional(),
  })
  .refine((row) => row.firstReviewedMs === null || row.firstReviewedMs <= row.elapsedMs)
  .refine(
    ({ status, practice: p }) =>
      !p ||
      ((!(p.recall || p.variation) || status === 'done') &&
        (!p.submitted || ((p.recall || p.variation) && !p.preparedUnopened)) &&
        (p.transferPassed === null || (p.variation && p.submitted))),
  );
const check = z.strictObject({
  caseId: digest,
  rep,
  mode: z.enum(['review', 'independent', 'evidence']),
  verdict: z.enum(['pass', 'block', 'failed']),
  expected: z.enum(['pass', 'block']).nullable(),
});
const experiment = z.strictObject({ courses: z.array(course), checks: z.array(check) });
type Course = z.infer<typeof course>;
type Check = z.infer<typeof check>;

function groups<T>(rows: T[], key: (row: T) => string) {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const name = key(row);
    const group = result.get(name);
    if (group) group.push(row);
    else result.set(name, [row]);
  }
  return result;
}

// Never choose the faster duplicate, even when it came from different sources.
function unique<T>(rows: T[], key: (row: T) => string) {
  const buckets = [...groups(rows, key).values()];
  const repeated = buckets.filter((g) => g.length > 1);
  const clean = buckets.filter((g) => g.length === 1).flat();
  return { clean, duplicateKeys: repeated.length, duplicateRows: rows.length - clean.length };
}

// Count missing repetition numbers up to each observed maximum. Unseen inputs
// and trailing repetitions have no manifest and cannot be inferred here.
function skipped<T extends { rep: number }>(rows: T[], key: (row: T) => string) {
  let gaps = 0;
  for (const group of groups(rows, key).values()) {
    const max = group.reduce((n, row) => Math.max(n, row.rep), 0);
    gaps += max + 1 - new Set(group.map((row) => row.rep)).size;
  }
  return gaps;
}

function timing(values: number[]) {
  values.sort((a, b) => a - b);
  const count = values.length;
  const mid = Math.floor(count / 2);
  const p50 = count ? (values[mid]! + values[count - 1 - mid]!) / 2 : null;
  const p = (fraction: number) => values[Math.ceil(fraction * count) - 1] ?? null;
  return { count, p50, p90: p(0.9), p95: p(0.95) };
}

function courseId(row: Course) {
  return row.input + '/' + row.rep;
}
function courseStats(rows: Course[]) {
  const { clean, duplicateKeys, duplicateRows } = unique(rows, courseId);
  const delivered = clean.filter((row) => row.status === 'done');
  const knownCostUsd = clean.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const unpriced = clean.filter((row) => row.costUsd === null).length;
  const measured = clean.filter((r) => r.practice);
  const usable = measured.filter((r) => r.practice!.recall || r.practice!.variation);
  const complete =
    clean.length > 0 &&
    measured.length === clean.length &&
    !duplicateRows &&
    !unpriced &&
    measured.every((r) => r.practice!.extraCostUsd !== null);
  const totalCostUsd = !clean.length || duplicateRows || unpriced ? null : knownCostUsd;
  return {
    duplicateKeys,
    duplicateRows,
    attempts: clean.length,
    practice: {
      measured: measured.length,
      missing: clean.length - measured.length,
      recall: measured.filter((r) => r.practice!.recall).length,
      variation: measured.filter((r) => r.practice!.variation).length,
      usable: usable.length,
      submitted: measured.filter((r) => r.practice!.submitted).length,
      tested: measured.filter((r) => r.practice!.transferPassed !== null).length,
      passed: measured.filter((r) => r.practice!.transferPassed === true).length,
      unopened: measured.filter((r) => r.practice!.preparedUnopened).length,
      costPerUsableUsd:
        complete && usable.length
          ? (knownCostUsd + measured.reduce((sum, r) => sum + r.practice!.extraCostUsd!, 0)) /
            usable.length
          : null,
    },
    distinctInputs: new Set(clean.map((row) => row.input)).size,
    delivered: delivered.length,
    failed: clean.filter((row) => row.status === 'failed').length,
    timeout: clean.filter((row) => row.status === 'timeout').length,
    within100s: delivered.filter((row) => row.elapsedMs <= 100000).length,
    within180s: delivered.filter((row) => row.elapsedMs <= 180000).length,
    within360s: delivered.filter((row) => row.elapsedMs <= 360000).length,
    elapsedMs: timing(delivered.map((row) => row.elapsedMs)),
    totalAttemptMs: clean.reduce((s, row) => s + row.elapsedMs, 0),
    firstReviewedMs: timing(
      clean.flatMap((row) => (row.firstReviewedMs === null ? [] : [row.firstReviewedMs])),
    ),
    unpriced,
    knownCostUsd,
    totalCostUsd,
    unitCostUsd: delivered.length && totalCostUsd !== null ? totalCostUsd / delivered.length : null,
  };
}

function pairedTiming(pairs: [Course, Course][], measure: (row: Course) => number | null) {
  const before: number[] = [],
    after: number[] = [],
    delta: number[] = [];
  for (const [a, b] of pairs) {
    const x = measure(a),
      y = measure(b);
    if (x === null || y === null) continue;
    before.push(x);
    after.push(y);
    delta.push(y - x);
  }
  return { before: timing(before), after: timing(after), delta: timing(delta) };
}

function courses(rows: Course[]) {
  const pairs: [Course, Course][] = [];
  let ambiguous = 0,
    missingBefore = 0,
    missingAfter = 0,
    sourceMismatch = 0;
  for (const group of groups(rows, courseId).values()) {
    const earlier = group.filter((r) => r.version === 'before');
    const later = group.filter((r) => r.version === 'after');
    if (earlier.length > 1 || later.length > 1) ambiguous++;
    else if (!earlier.length) missingBefore++;
    else if (!later.length) missingAfter++;
    else if (earlier[0]!.sources !== later[0]!.sources) sourceMismatch++;
    else pairs.push([earlier[0]!, later[0]!]);
  }
  const both = pairs.filter(([a, b]) => a.status === 'done' && b.status === 'done');
  const unaffected = pairs.filter((pair) =>
    pair.every((row) => row.interruption === 'none' || row.interruption === 'other'),
  );
  const priced = pairs.filter(([a, b]) => a.costUsd !== null && b.costUsd !== null);
  return {
    before: courseStats(rows.filter((r) => r.version === 'before')),
    after: courseStats(rows.filter((r) => r.version === 'after')),
    paired: {
      ambiguous,
      missingBefore,
      missingAfter,
      sourceMismatch,
      skippedReps: skipped(rows, (r) => r.input),
      matched: pairs.length,
      withoutProviderInterruptions: {
        classified: pairs.filter((pair) => pair.every((row) => row.interruption !== undefined))
          .length,
        matched: unaffected.length,
        beforeDone: unaffected.filter(([row]) => row.status === 'done').length,
        afterDone: unaffected.filter(([, row]) => row.status === 'done').length,
      },
      distinctInputs: new Set(pairs.map(([a]) => a.input)).size,
      bothDone: both.length,
      neitherDone: pairs.filter(([a, b]) => a.status !== 'done' && b.status !== 'done').length,
      onlyBeforeDone: pairs.filter(([a, b]) => a.status === 'done' && b.status !== 'done').length,
      onlyAfterDone: pairs.filter(([a, b]) => a.status !== 'done' && b.status === 'done').length,
      elapsedMs: pairedTiming(both, (r) => r.elapsedMs),
      firstReviewedMs: pairedTiming(pairs, (r) => r.firstReviewedMs),
      bothPriced: priced.length,
      pricedCostUsd: priced.length
        ? {
            before: priced.reduce((sum, [a]) => sum + a.costUsd!, 0),
            after: priced.reduce((sum, [, b]) => sum + b.costUsd!, 0),
          }
        : null,
    },
  };
}

function checkId(row: Check) {
  return row.caseId + '/' + row.rep;
}
function checkStats(rows: Check[], mode: Check['mode']) {
  const { clean, duplicateKeys, duplicateRows } = unique(
    rows.filter((row) => row.mode === mode),
    checkId,
  );
  const valid = clean.filter((row) => row.verdict !== 'failed');
  const positive = valid.filter((row) => row.expected === 'block');
  const negative = valid.filter((row) => row.expected === 'pass');
  const missedBlocks = positive.filter((row) => row.verdict === 'pass').length;
  const falseBlocks = negative.filter((row) => row.verdict === 'block').length;
  return {
    duplicateKeys,
    duplicateRows,
    attempts: clean.length,
    distinctCases: new Set(clean.map((row) => row.caseId)).size,
    failed: clean.length - valid.length,
    passed: valid.filter((row) => row.verdict === 'pass').length,
    blocked: valid.filter((row) => row.verdict === 'block').length,
    unlabelled: clean.filter((row) => row.expected === null).length,
    expectedBlockValid: positive.length,
    expectedPassValid: negative.length,
    missedBlocks,
    falseBlocks,
    missRate: positive.length ? missedBlocks / positive.length : null,
    falseBlockRate: negative.length ? falseBlocks / negative.length : null,
  };
}
function checks(rows: Check[]) {
  const scored: Check[] = [];
  const completeCases = new Set<string>();
  let ambiguous = 0,
    missing = 0,
    failed = 0,
    complete = 0,
    unanimousPass = 0,
    unanimousBlock = 0,
    unlabelled = 0;
  for (const set of groups(rows, checkId).values()) {
    if (new Set(set.map((row) => row.mode)).size !== set.length) ambiguous++;
    else if (set.length !== 3) missing++;
    else if (set.some((row) => row.verdict === 'failed')) failed++;
    else {
      complete++;
      completeCases.add(set[0]!.caseId);
      if (set.every((row) => row.verdict === 'pass')) unanimousPass++;
      if (set.every((row) => row.verdict === 'block')) unanimousBlock++;
      if (set.some((row) => row.expected === null)) unlabelled++;
      else scored.push(...set);
    }
  }
  const byMode = (set: Check[]) => ({
    review: checkStats(set, 'review'),
    independent: checkStats(set, 'independent'),
    evidence: checkStats(set, 'evidence'),
  });
  return {
    scope: 'wholeDraftOnly',
    ...byMode(rows),
    paired: {
      ambiguous,
      missing,
      failed,
      complete,
      distinctCases: completeCases.size,
      unanimousPass,
      unanimousBlock,
      disagreed: complete - unanimousPass - unanimousBlock,
      unlabelled,
      scorable: scored.length / 3,
      skippedReps: skipped(rows, (r) => r.caseId),
      ...byMode(scored),
    },
  };
}

export function lessonPairs(data: unknown) {
  const parsed = experiment.parse(data);
  for (const group of groups(parsed.courses, (row) => row.input).values()) {
    if (new Set(group.map((row) => row.holdout)).size !== 1)
      throw new Error('Sample splits overlap.');
  }
  for (const group of groups(parsed.checks, (row) => row.caseId).values()) {
    if (new Set(group.map((row) => row.expected).filter((label) => label !== null)).size > 1)
      throw new Error('Conflicting draft labels.');
  }
  return {
    courses: {
      main: courses(parsed.courses.filter((row) => !row.holdout)),
      holdout: courses(parsed.courses.filter((row) => row.holdout)),
    },
    checks: checks(parsed.checks),
  };
}

async function readExperiment(file: string) {
  const path = await realpath(file);
  if (path.split(sep).some((part) => part.toLowerCase() === 'eval'))
    throw new Error('Use an isolated experiment file.');
  return lessonPairs(JSON.parse(await readFile(path, 'utf8')));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  readExperiment(process.argv[2] ?? '')
    .then((result) => console.info(JSON.stringify(result, null, 2)))
    .catch(() => {
      console.error('无法读取匿名实验，请检查文件、样本分组和稿件标签。');
      process.exitCode = 1;
    });
}
