import { expect, it } from 'vitest';
import {
  adjudicate,
  ballotSchema,
  compareBallots,
  emptyBallot,
  type Ballot,
  type Entry,
  type Key,
} from './ballot';
import { score } from './metrics';

function fixture() {
  // Synthetic counters only; no model output or human research ratings.
  const rows: Entry[] = [];
  for (let i = 0; i < 3; i++)
    for (const condition of ['direct_llm', 'review_pipeline'] as const) {
      rows.push({
        code: 'R' + rows.length,
        caseId: 'c' + i,
        condition,
        role: i === 2 ? 'ai_app' : 'backend',
        family: i === 2 ? 'b' : 'a',
        category: i === 2 ? 'correct' : 'insufficient_context',
        targets: i === 2 ? [] : [1, 2],
        problemItems: i === 1 ? [] : i === 2 ? [false] : [true, true, false],
        failure: null,
      });
    }
  const key: Key = {
    version: 1,
    edition: 'a'.repeat(64),
    runId: 'debug',
    pool: 'dev',
    preview: false,
    seed: 13,
    secondary: rows.slice(0, 2).map((e) => e.code),
    rows,
  };
  const primary = emptyBallot(key.edition, 'primary', rows);
  for (const row of primary.rows) {
    row.reviewed = true;
    for (const g of row.grades) {
      const issue = rows.find((e) => e.code === row.code)!.problemItems[g.item - 1];
      g.matchedPoint = issue ? 1 : null;
      g.advice = issue ? g.item : null;
      g.unsupportedNegative = g.item === 2;
    }
  }
  const secondary: Ballot = {
    ...structuredClone(primary),
    assignment: 'secondary',
    rows: structuredClone(primary.rows.slice(0, 2)),
  };
  return { key, primary, secondary };
}
it('counts unique matches, duplicates, missed gold and empty or positive-only feedback', () => {
  const { key, primary, secondary } = fixture();
  const result = score(key, primary, secondary, undefined, 50);
  expect(result.overall.direct_llm).toMatchObject({
    tp: 1,
    fp: 1,
    fn: 3,
    precision: 0.5,
    recall: 0.25,
    noProblemOutputs: 2,
    meanAdvice: 1.5,
    insufficientCases: 2,
    unsupportedNegatives: 1,
    casesWithUnsupportedNegative: 1,
  });
  expect(result.byRole.ai_app!.direct_llm).toMatchObject({
    precision: null,
    recall: null,
    meanAdvice: null,
    unsupportedPerInsufficientCase: null,
  });
  expect(result.byRole.backend!.pairedDifference.precision!.interval95).toBeNull();
  expect(result.overall.pairedDifference.precision!.interval95).toEqual([0, 0]);
  expect(result.overall.pairedDifference.precision!.validDraws).toBeLessThan(50);
});
it('resamples complete families with both methods using the same draws', () => {
  const { key, primary, secondary } = fixture();
  primary.rows[1]!.grades[1]!.matchedPoint = 2;
  secondary.rows[1]!.grades[1]!.matchedPoint = 2;
  // Both cases in family a share a draw; the other family has no detections.
  const run = () => score(key, primary, secondary, undefined, 200);
  const result = run();
  expect(run()).toEqual(result);
  expect(result.overall.pairedDifference.recall).toMatchObject({
    estimate: 0.25,
    interval95: [0.25, 0.25],
  });
  expect(result.overall.pairedDifference.recall!.validDraws).toBeGreaterThan(0);
});
it('retains the failed side and discloses removal of the pair from estimates', () => {
  const { key, primary, secondary } = fixture();
  key.rows[2]!.failure = 'failed-call';
  const out = score(key, primary, secondary, undefined, 10);
  expect(out).toMatchObject({
    plannedCases: 3,
    pairedCases: 2,
    excludedCases: ['c1'],
    failures: [{ caseId: 'c1', condition: 'direct_llm', reason: 'failed-call' }],
  });
  expect(out.overall.review_pipeline.outputs).toBe(2);
});
it('rejects unfinished, swapped, cross-edition, duplicate, inapplicable and out-of-range ratings', () => {
  for (const mutate of [
    (b: Ballot) => {
      b.rows[2]!.reviewed = false;
    },
    (b: Ballot) => {
      b.edition = 'b'.repeat(64);
    },
    (b: Ballot) => {
      b.rows[0] = b.rows[1]!;
    },
    (b: Ballot) => {
      b.rows[0]!.grades[0]!.matchedPoint = 3;
    },
    (b: Ballot) => {
      b.rows[0]!.grades[2]!.advice = 1;
    },
    (b: Ballot) => {
      b.rows[0]!.grades[0]!.unsupportedNegative = null;
    },
    (b: Ballot) => {
      b.rows[0]!.grades.pop();
    },
  ]) {
    const { key, primary, secondary } = fixture();
    mutate(primary);
    expect(() => compareBallots(key, primary, secondary)).toThrow();
  }
  const { key, primary, secondary } = fixture();
  expect(() => compareBallots(key, primary, primary)).toThrow();
  secondary.rows[0]!.grades[0]!.advice = 3;
  expect(ballotSchema.safeParse(secondary).success).toBe(false);
});
it('keeps independent disagreements and permits adjudication only on disputed fields', () => {
  const { key, primary, secondary } = fixture();
  secondary.rows[0]!.grades[0]!.advice = 0;
  const agreement = compareBallots(key, primary, secondary);
  expect(agreement).toMatchObject({
    overlapOutputs: 2,
    agreedOutputs: 1,
    comparedFields: 14,
    agreedFields: 13,
    differences: [{ code: 'R0', field: '1.advice', primary: 1, secondary: 0 }],
  });
  expect(() => score(key, primary, secondary)).toThrow('人工裁决');
  const resolution: Ballot = {
    ...structuredClone(secondary),
    assignment: 'resolution',
    rows: [structuredClone(secondary.rows[0]!)],
  };
  expect(score(key, primary, secondary, resolution, 10).overall.direct_llm.meanAdvice).toBe(1);
  resolution.rows[0]!.grades[1]!.advice = 0;
  expect(() => adjudicate(key, primary, secondary, resolution)).toThrow('已达成一致');
  expect(primary.rows[0]!.grades[0]!.advice).toBe(1);
});
