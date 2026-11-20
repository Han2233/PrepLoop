import { expect, it } from 'vitest';
import scratch from '../data/scratch/cases/dev/scratch-handoff-01.json';
import { evalCaseSchema, type Annotation } from '../schemas/case';
import { agreementReport } from './agreement';

const example = evalCaseSchema.parse(scratch);
function raw(annotatorId: string, labels: boolean[]): Annotation {
  return {
    caseId: example.caseId,
    annotatorId,
    points: labels.map((judgeable, i) => ({
      pointId: 'p' + i,
      expectedPoint: '第 ' + i + ' 个格式要点',
      judgeable,
      evidence: [],
    })),
  };
}
function compare(left: boolean[], right: boolean[]) {
  return agreementReport('a', 'b', [{ example, left: raw('a', left), right: raw('b', right) }]);
}
it.each([
  {
    left: [true, true, true, false],
    right: [true, true, false, false],
    agreement: 0.75,
    kappa: 0.5,
  },
  { left: [true, false], right: [true, false], agreement: 1, kappa: 1 },
  { left: [true, false], right: [false, true], agreement: 0, kappa: -1 },
  { left: [true, true], right: [true, true], agreement: 1, kappa: null },
  { left: [], right: [], agreement: null, kappa: null },
])(
  'computes chance-corrected agreement for $left and $right',
  ({ left, right, agreement, kappa }) => {
    expect(compare(left, right)).toMatchObject({ agreement, kappa });
  },
);

it('matches stable case and point IDs and discloses absent submissions, one-sided points and conflicting rules', () => {
  const left = raw('a', [true, true, true]);
  const right = raw('b', [true, false]);
  left.points[0]!.criterionId = 'one';
  right.points[0]!.criterionId = 'two';
  left.points[1]!.expectedPoint = '补充措辞';
  left.points[1]!.criterionId = 'shared-rule';
  right.points[1]!.criterionId = 'shared-rule';
  right.points.reverse();
  const report = agreementReport('a', 'b', [
    { example, left, right },
    { example: { ...example, caseId: 'scratch-missing' }, left: null, right: null },
  ]);
  expect(report).toMatchObject({
    pairedCases: 1,
    compared: 1,
    agreed: 0,
    oneSided: 1,
    unaligned: 1,
    differences: 3,
    agreement: 0,
    kappa: 0,
  });
  expect(report.cases[0]?.points[1]).toMatchObject({
    pointId: 'p1',
    differences: ['judgeable', 'expectedPoint'],
  });
  expect(report.cases[1]?.missing).toEqual(['a', 'b']);
  expect(() => agreementReport('a', 'A', [])).toThrow('两位不同');
});

it('shows wording, rule, issue type and evidence differences even when judgments agree', () => {
  const left = raw('a', [true]);
  const right = raw('b', [true]);
  const item = right.points[0]!;
  item.expectedPoint = '另一种表述';
  item.criterionId = 'optional';
  item.issueType = 'unclear_expression';
  item.evidence = [{ utteranceId: 'answer', charStart: 0, charEnd: 1, quote: '我' }];
  const report = agreementReport('a', 'b', [{ example, left, right }]);
  expect(report).toMatchObject({ agreement: null, unaligned: 1 });
  expect(report.cases[0]?.points[0]?.differences).toEqual([
    'expectedPoint',
    'criterionId',
    'issueType',
    'evidence',
  ]);
  const a = item.evidence[0]!;
  const b = { ...a, charStart: 1, charEnd: 2, quote: '核' };
  left.points[0]!.evidence = [a, b];
  item.evidence = [b, a];
  expect(
    agreementReport('a', 'b', [{ example, left, right }]).cases[0]?.points[0]?.differences,
  ).not.toContain('evidence');
});
