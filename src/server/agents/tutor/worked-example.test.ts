import { expect, it } from 'vitest';
import { z } from 'zod';
import {
  exampleEvidence,
  exampleGuidance,
  exampleIssues,
  exampleReadings,
  workedExample,
} from './worked-example';
it('computes shared readings independently and never invents a quotient for a zero denominator', () => {
  const input = {
    facts: '课堂示意',
    conclusion: '比较两组记录。',
    calculations: [
      { label: '占比', left: 1, operation: 'percent', right: 4 },
      { label: '空组', left: 0, operation: 'divide', right: 0 },
      { label: '和', left: 0.1, operation: 'add', right: 0.2 },
    ],
  };
  expect(exampleReadings(workedExample.parse(input)).map((r) => r.value)).toEqual([25, null, 0.3]);
  expect(
    workedExample.safeParse({ ...input, calculations: [{ ...input.calculations[0], value: 100 }] })
      .success,
  ).toBe(false);
});
it('preserves a small change on a large base and never renders a recurring fraction as exact', () => {
  const data = workedExample.parse({
    facts: '课堂示意',
    conclusion: '观察差异。',
    calculations: [
      { label: '小变化', left: 1e12, operation: 'add', right: 1 },
      { label: '比例', left: 1, operation: 'divide', right: 3 },
      { label: '百分比', left: 1, operation: 'percent', right: 6 },
      { label: '负值', left: 0.1, operation: 'subtract', right: 0.3 },
    ],
  });
  expect(exampleReadings(data).map((r) => r.value)).toEqual([1000000000001, '1/3', '50/3', -0.2]);
});

const sketch = { facts: '课堂示意', conclusion: '观察变化', calculations: [] };
const checked = (probe: unknown) => workedExample.parse({ ...sketch, probe });

it('keeps qualitative and old plans unverified and accepts only finite structured operations', () => {
  expect(exampleIssues(workedExample.parse(sketch))).toEqual([]);
  expect(exampleEvidence(workedExample.parse(sketch))).toBeNull();
  expect(exampleEvidence()).toBeNull();
  expect(
    workedExample.safeParse({ ...sketch, probe: { kind: 'script', code: '1+1' } }).success,
  ).toBe(false);
  expect(
    workedExample.safeParse({
      ...sketch,
      probe: { kind: 'requires', all: ['x'], present: [], allowed: false, code: '1+1' },
    }).success,
  ).toBe(false);
  expect(() => z.toJSONSchema(workedExample, { io: 'input' })).not.toThrow();
  for (const kind of ['rank', 'sets', 'rows', 'events', 'requires'])
    expect(exampleGuidance).toContain(kind);
});

it('checks a real cutoff and a full-list control while keeping eligible items outside the pool absent', () => {
  const rank = {
    kind: 'rank',
    before: ['A', 'B', 'C'],
    after: ['C', 'B', 'A'],
    eligible: ['C', 'D'],
    k: 2,
    hits: [false, true],
  };
  expect(exampleIssues(checked(rank))).toEqual([]);
  expect(exampleEvidence(checked(rank))).toMatchObject({
    computed: { hits: [false, true] },
    contrast: { k: 3, hits: [true, true] },
  });
  for (const swap of [{ k: 3 }, { k: 4 }, { after: ['D', 'B', 'A'] }, { before: ['A', 'A', 'C'] }])
    expect(exampleIssues(checked({ ...rank, ...swap }))).not.toHaveLength(0);
  expect(exampleIssues(checked({ ...rank, eligible: ['absent'], hits: [false, false] }))).toEqual(
    [],
  );
  expect(exampleIssues(checked({ ...rank, k: 3, hits: [true, true] }))).toEqual([]);
});

it('reconciles multiplicity even when both totals and sets are equal', () => {
  const bags = { kind: 'sets', before: ['A', 'A', 'B'], after: ['A', 'B', 'B'], change: 'both' };
  expect(exampleEvidence(checked(bags))).toMatchObject({
    computed: { missing: ['A'], extra: ['B'] },
    contrast: { sameDistinct: true, sameSize: true },
  });
  expect(exampleIssues(checked({ ...bags, change: 'same' }))).not.toHaveLength(0);
  expect(exampleIssues(checked({ ...bags, after: ['B', 'A'], change: 'loss' }))).toEqual([]);
  expect(exampleIssues(checked({ ...bags, after: ['A', 'B', 'A'], change: 'same' }))).toEqual([]);
});

it('groups strictly by the specified key, excludes missing identities, and recomputes the union', () => {
  const groups = {
    kind: 'rows',
    data: [
      ['X', 'p'],
      ['X', 'p'],
      ['Z', 'p'],
      ['Z', null],
    ],
    groups: 2,
    distinct: 1,
  };
  expect(exampleEvidence(checked(groups))).toMatchObject({
    computed: {
      groups: [
        { key: 'X', rows: 2, distinct: 1 },
        { key: 'Z', rows: 2, distinct: 1 },
      ],
      distinct: 1,
    },
    contrast: { sumOfDistinct: 2 },
  });
  expect(exampleIssues(checked(groups))).toEqual([]);
  expect(exampleIssues(checked({ ...groups, distinct: 2 }))).not.toHaveLength(0);
  expect(
    exampleIssues(
      checked({
        ...groups,
        data: [
          ['X', 'p'],
          ['X', null],
        ],
      }),
    ),
  ).not.toHaveLength(0);
});

it('separates repeated values from event identity and distinguishes winner policies', () => {
  const events = {
    kind: 'events',
    starts: ['s', 't', 's'],
    ends: [1, 3, 2],
    policy: 'lastStarted',
    winner: 3,
  };
  expect(exampleIssues(checked(events))).toEqual([]);
  expect(exampleEvidence(checked(events))).toMatchObject({
    computed: { winner: 3, matchingValue: [1, 3] },
    contrast: { winner: 1 },
  });
  expect(exampleIssues(checked({ ...events, winner: 1 }))).not.toHaveLength(0);
  expect(exampleIssues(checked({ ...events, ends: [1, 3, 3] }))).not.toHaveLength(0);
  expect(exampleIssues(checked({ ...events, policy: 'firstFinished', winner: 1 }))).toEqual([]);
});

it('swaps one required condition, leaving unrelated context intact', () => {
  const rule = { kind: 'requires', all: ['A', 'B'], present: ['A', 'B', 'C'], allowed: true };
  expect(exampleIssues(checked(rule))).toEqual([]);
  expect(exampleEvidence(checked(rule))).toMatchObject({
    computed: { allowed: true },
    contrast: { allowed: false, present: ['B', 'C'] },
  });
  expect(exampleIssues(checked({ ...rule, present: ['B', 'C'] }))).not.toHaveLength(0);
  expect(exampleIssues(checked({ ...rule, present: ['C'], allowed: false }))).toEqual([]);
  expect(exampleEvidence(checked({ ...rule, present: ['C'], allowed: false }))).toMatchObject({
    contrast: { allowed: false, present: ['C', 'A'] },
  });
});
