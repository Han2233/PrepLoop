import { expect, it } from 'vitest';
import scratchIndex from './data/scratch/split-index.json';
import { caseIndexSchema, type CaseGroup } from './schemas/case';
import { checkAssignments, checkFormalTextPlan, proposeSplit } from './split';

const index = caseIndexSchema.parse(scratchIndex);
const options = { seed: 7607, devPerRole: 1, testPerRole: 2 };

it('keeps transitive families and scenarios together across roles and reproduces the exact proposal', () => {
  const plan = proposeSplit(index, options);
  expect(proposeSplit([...index].reverse(), options)).toEqual(plan);
  expect(plan.assignments.map((row) => row.caseId)).toEqual(index.map((row) => row.caseId).sort());
  const assigned = new Map(plan.assignments.map((row) => [row.caseId, row.split]));
  expect(
    new Set(
      ['scratch-index-a1', 'scratch-index-b1', 'scratch-index-b2'].map((id) => assigned.get(id)),
    ),
  ).toEqual(new Set(['test']));
  for (const role of ['backend', 'ai_app']) {
    expect(
      plan.assignments.filter((row) => row.roleId === role && row.split === 'dev'),
    ).toHaveLength(1);
    expect(
      plan.assignments.filter((row) => row.roleId === role && row.split === 'test'),
    ).toHaveLength(2);
  }
});

function sizes(lengths: number[]): CaseGroup[] {
  return lengths.flatMap((length, group) =>
    Array.from({ length }, (_, i) => ({
      roleId: 'backend',
      caseId: 'scratch-' + group + '-' + i,
      questionFamily: 'family-' + group,
      projectScenario: 'scene-' + group + '-' + i,
    })),
  );
}

it('finds an exact combination even when taking the first group would leave no feasible completion', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const plan = proposeSplit(sizes([4, 3, 3]), { seed, devPerRole: 6, testPerRole: 4 });
    expect(
      new Set(plan.assignments.filter((r) => r.split === 'dev').map((r) => r.questionFamily)),
    ).toEqual(new Set(['family-1', 'family-2']));
  }
});

it('rejects impossible quotas, duplicate cases and partitions crossing either grouping axis', () => {
  expect(() => proposeSplit(sizes([4]), { seed: 0, devPerRole: 2, testPerRole: 2 })).toThrow(
    '无法满足配额',
  );
  expect(() => proposeSplit(index, { ...options, devPerRole: 2 })).toThrow('配额之和不符');
  expect(() => proposeSplit([index[0]!, index[0]!], options)).toThrow('重复');
  for (const key of ['questionFamily', 'projectScenario'] as const) {
    const rows = sizes([1, 1]);
    rows[1]![key] = rows[0]![key];
    expect(() =>
      checkAssignments([
        { ...rows[0]!, split: 'dev' },
        { ...rows[1]!, split: 'test' },
      ]),
    ).toThrow('跨集合');
  }
});

it('applies the protocol quotas to a confirmed formal mapping without constraining scratch proposals', () => {
  expect(() => checkFormalTextPlan(proposeSplit(index, options))).toThrow('各 10 个开发');
  const metadata = ['backend', 'ai_app'].flatMap((roleId) =>
    Array.from({ length: 30 }, (_, i) => ({
      caseId: roleId + '-' + i,
      roleId,
      questionFamily: 'family-' + i,
      projectScenario: 'scene-' + i,
    })),
  );
  const plan = proposeSplit(metadata, { seed: 7607, devPerRole: 10, testPerRole: 20 });
  expect(() => checkFormalTextPlan(plan)).not.toThrow();
  expect(plan.assignments.filter((r) => r.split === 'test')).toHaveLength(40);
});
