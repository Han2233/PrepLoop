import { isDeepStrictEqual } from 'node:util';
import { idSchema, type Annotation, type EvalCase } from '../schemas/case';
import { readRaw } from './workbook';

type Point = Annotation['points'][number];
export const differenceLabels = {
  oneSided: '仅一方列出',
  judgeable: '能否判断',
  expectedPoint: '要点表述',
  criterionId: '评价规则引用',
  issueType: '问题类型',
  isProblem: '应检问题',
  evidence: '原话证据',
};
type Difference = keyof typeof differenceLabels;

function sortedEvidence(point: Point) {
  return point.evidence
    .map((s) => JSON.stringify([s.utteranceId, s.charStart, s.charEnd, s.quote]))
    .sort();
}

function comparePoints(left: Annotation, right: Annotation) {
  const a = new Map(left.points.map((p) => [p.pointId, p]));
  const b = new Map(right.points.map((p) => [p.pointId, p]));
  const ids = [...new Set([...a.keys(), ...b.keys()])].sort();
  return ids.map((pointId) => {
    const first = a.get(pointId) ?? null;
    const second = b.get(pointId) ?? null;
    const differences: Difference[] = [];
    let needsAlignment = false;
    if (first && second) {
      // A locally assigned ID such as "p1" can name different observations in independent sheets.
      needsAlignment =
        first.criterionId && second.criterionId
          ? first.criterionId !== second.criterionId
          : first.expectedPoint !== second.expectedPoint;
      for (const field of [
        'judgeable',
        'expectedPoint',
        'criterionId',
        'issueType',
        'isProblem',
      ] as const) {
        if (first[field] !== second[field]) differences.push(field);
      }
      if (!isDeepStrictEqual(sortedEvidence(first), sortedEvidence(second)))
        differences.push('evidence');
    } else differences.push('oneSided');
    return { pointId, left: first, right: second, differences, needsAlignment };
  });
}

type CasePair = { example: EvalCase; left: Annotation | null; right: Annotation | null };
export function agreementReport(leftId: string, rightId: string, pairs: CasePair[]) {
  if (idSchema.parse(leftId).toLowerCase() === idSchema.parse(rightId).toLowerCase())
    throw new Error('请选择两位不同的标注者');
  const cases = pairs.map(({ example, left, right }) => ({
    caseId: example.caseId,
    question: example.input.question,
    answer: example.input.answer,
    context: example.input.context,
    missing: [!left ? leftId : null, !right ? rightId : null].filter(
      (id): id is string => id !== null,
    ),
    points: left && right ? comparePoints(left, right) : [],
  }));

  let compared = 0,
    agreed = 0,
    leftYes = 0,
    rightYes = 0;
  let oneSided = 0,
    unaligned = 0,
    differences = 0;
  for (const item of cases) {
    for (const point of item.points) {
      if (point.differences.length) differences++;
      if (!point.left || !point.right) {
        oneSided++;
        continue;
      }
      if (point.needsAlignment) {
        unaligned++;
        continue;
      }
      compared++;
      if (point.left.judgeable) leftYes++;
      if (point.right.judgeable) rightYes++;
      if (point.left.judgeable === point.right.judgeable) agreed++;
    }
  }
  const expectedNumerator = leftYes * rightYes + (compared - leftYes) * (compared - rightYes);
  const denominator = compared * compared - expectedNumerator;
  return {
    leftId,
    rightId,
    cases,
    pairedCases: cases.filter((row) => !row.missing.length).length,
    compared,
    agreed,
    leftYes,
    rightYes,
    oneSided,
    unaligned,
    differences,
    agreement: compared ? agreed / compared : null,
    kappa: denominator ? (compared * agreed - expectedNumerator) / denominator : null,
  };
}
export type AgreementReport = ReturnType<typeof agreementReport>;

export async function readReport(root: string, leftId: string, rightId: string, cases: EvalCase[]) {
  const pairs = await Promise.all(
    cases.map(async (example) => {
      const [left, right] = await Promise.all([
        readRaw(root, leftId, example),
        readRaw(root, rightId, example),
      ]);
      return { example, left, right };
    }),
  );
  return agreementReport(leftId, rightId, pairs);
}
