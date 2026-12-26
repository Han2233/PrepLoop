import { expect, it } from 'vitest';
import { lessonScreen } from './lesson-screen';

const input = 'a'.repeat(64);
const audit = {
  input,
  author: 'baseline',
  reviewer: 'candidate',
  elapsedMs: 100,
  costUsd: 0.01,
  status: 'pass',
};
it('counts timeouts and costs of failed attempts, never substitutes a short failure for a delivered lesson', () => {
  const row = {
    input,
    version: 'candidate',
    repetition: 1,
    elapsedMs: 1000,
    status: 'done',
    costUsd: 1,
  };
  const t = lessonScreen({
    courses: [
      row,
      { ...row, repetition: 2, elapsedMs: 100, status: 'failed' },
      { ...row, repetition: 3, status: 'timeout', elapsedMs: 360000, costUsd: null },
    ],
    audits: [],
  });
  expect(t.courses.candidate).toMatchObject({
    attempts: 3,
    delivered: 1,
    within180s: 1,
    p50Ms: 1000,
    knownCostUsd: 2,
    unpriced: 1,
    unitCostUsd: null,
  });
  expect(t.courses.baseline.p50Ms).toBeNull();
});
it('pairs reviewers on the exact draft and only calls a complete triplet a disagreement', () => {
  const a = [1, 2, 3].map((repetition) => ({ ...audit, repetition }));
  const trial = (audits: unknown[]) => lessonScreen({ courses: [], audits });
  const partial = trial([...a.slice(0, 1), { ...a[1], status: 'revise' }]);
  expect(partial.audits.candidate).toMatchObject({ complete: 0, disagreements: 0 });
  const r = trial([
    ...a.map((item) => ({ ...item, reviewer: 'baseline' })),
    a[0],
    a[1],
    { ...a[2], status: 'revise' },
  ]);
  expect(r.audits.candidate).toMatchObject({ complete: 1, disagreements: 1 });
  expect(r.pairedDrafts).toBe(1);
  expect(() => trial([...a, a[0]])).toThrow();
  expect(() => trial([{ ...a[0], answer: 'sensitive' }])).toThrow();
});
