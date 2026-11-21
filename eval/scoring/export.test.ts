import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readCases } from '../dataset';
import { reviewCondition, type Output } from '../runners/records';
import { caseInput } from '../runners/review';
import { loadSettings } from '../runners/settings';
import { type Annotation } from '../schemas/case';
import { exportBlind, type Reference } from './export';
import { score } from './metrics';

const runtime = await loadSettings(process.cwd());
const cases = await readCases(join(process.cwd(), 'eval/data/scratch'), 'dev');
function setup() {
  const references = new Map<string, Reference>(),
    outputs: Output[] = [];
  for (const c of cases) {
    const example = { ...c, answerCategory: 'partially_correct' as const };
    const annotation: Annotation = {
      caseId: c.caseId,
      points: [
        {
          pointId: 'private-positive-id',
          expectedPoint: '参考一',
          judgeable: true,
          isProblem: false,
          evidence: [],
        },
        {
          pointId: 'private-issue-id',
          expectedPoint: '参考二',
          judgeable: false,
          issueType: 'insufficient_context',
          evidence: [],
        },
      ],
    };
    references.set(c.caseId, { example, annotation, roleName: '后端开发' });
    for (const condition of reviewCondition.options)
      outputs.push({
        caseId: c.caseId,
        condition,
        status: 'succeeded',
        input: caseInput(c, runtime),
        result: {
          status: 'reviewed',
          findings: [
            { issueType: 'insufficient_context', claim: '请澄清', suggestion: '补充说明' },
          ],
          privateDraft: 'private-only',
          model: 'hidden-model',
        },
      });
  }
  return {
    runId: 'test-run',
    seed: 31,
    preview: false,
    pool: 'dev' as const,
    references,
    outputs,
    secondaryCases: [cases[0]!.caseId],
  };
}
it('blindly exports a deterministic shuffled deck and only the preselected pair for overlap', () => {
  const opts = setup();
  const a = exportBlind(opts),
    b = exportBlind({ ...opts, outputs: [...opts.outputs].reverse() });
  expect(a).toEqual(b);
  expect(exportBlind({ ...opts, seed: 49 }).key.edition).not.toBe(a.key.edition);
  const publicText = JSON.stringify([a.primary, a.secondary]);
  for (const id of [
    'review_pipeline',
    'direct_llm',
    'private-only',
    'hidden-model',
    'private-issue-id',
    'private-positive-id',
    'current.question',
    'partially_correct',
    ...opts.references.keys(),
  ])
    expect(publicText).not.toContain(id);
  expect(a.primary.markdown).toContain(cases[0]!.input.answer);
  expect(a.primary.markdown).toContain('信息不足 · 应检问题');
  expect(a.key.rows[0]!.targets).toEqual([2]);
  expect(a.secondary.ballot.rows.map((r) => r.code).sort()).toEqual(
    a.key.rows
      .filter((e) => e.caseId === cases[0]!.caseId)
      .map((e) => e.code)
      .sort(),
  );
  expect(a.primary.ballot.rows).toHaveLength(4);
  expect(
    a.primary.ballot.rows.every(
      (r) =>
        !r.reviewed &&
        r.grades.every(
          (g) => g.advice === null && g.matchedPoint === null && g.unsupportedNegative === null,
        ),
    ),
  ).toBe(true);
});
it('does not treat missing gold or missing classification as an empty final issue set', () => {
  const opts = setup();
  delete opts.references.get(cases[0]!.caseId)!.annotation;
  expect(() => exportBlind(opts)).toThrow('裁决标注');
  const preview = exportBlind({ ...opts, pool: 'scratch', preview: true });
  expect(() => score(preview.key, preview.primary.ballot, preview.secondary.ballot)).toThrow(
    '未经裁决',
  );
  expect(() => exportBlind({ ...opts, pool: 'formal', preview: true })).toThrow();
  const ref = opts.references.get(cases[1]!.caseId)!;
  opts.references.delete(cases[0]!.caseId);
  delete ref.annotation!.points[0]!.isProblem;
  expect(() =>
    exportBlind({
      ...opts,
      outputs: opts.outputs.filter((r) => r.caseId === cases[1]!.caseId),
      secondaryCases: [cases[1]!.caseId],
    }),
  ).toThrow('应检问题');
});
it('refuses mixed snapshots, echoed identifiers, missing pairs, and invalid secondary subsets', () => {
  const opts = setup();
  expect(() => exportBlind({ ...opts, outputs: opts.outputs.slice(1) })).toThrow('两种条件');
  expect(() => exportBlind({ ...opts, secondaryCases: ['unknown'] })).toThrow('复核子集');
  const row = opts.outputs[0]!;
  if (row.status !== 'succeeded') throw new Error();
  row.result.findings[0]!.claim = 'review_pipeline';
  expect(() => exportBlind(opts)).toThrow('内部编号');
  row.input.resume = { id: 'resume', text: 'changed' };
  expect(() => exportBlind(opts)).toThrow('快照');
});
