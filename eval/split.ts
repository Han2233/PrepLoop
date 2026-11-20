import { createHash } from 'node:crypto';
import {
  caseIndexSchema,
  splitPlanSchema,
  type Assignment,
  type CaseGroup,
  type SplitPlan,
} from './schemas/case';

type Quotas = Pick<SplitPlan, 'devPerRole' | 'testPerRole'>;
export const textExperimentQuotas = { devPerRole: 10, testPerRole: 20 } as const;

export function checkFormalTextPlan(plan: SplitPlan) {
  const roles = new Set(plan.assignments.map((row) => row.roleId));
  if (
    plan.devPerRole !== textExperimentQuotas.devPerRole ||
    plan.testPerRole !== textExperimentQuotas.testPerRole ||
    roles.size !== 2 ||
    !roles.has('backend') ||
    !roles.has('ai_app')
  ) {
    throw new Error(
      '正式文字集的 splits.json 须覆盖 backend 与 ai_app 两岗，各 10 个开发、20 个测试案例',
    );
  }
  checkAssignments(plan.assignments, plan);
}
const groupKeys = (row: CaseGroup) => [
  'family:' + row.questionFamily,
  'scenario:' + row.projectScenario,
];
const byId = (left: CaseGroup, right: CaseGroup) =>
  left.caseId < right.caseId ? -1 : left.caseId > right.caseId ? 1 : 0;

export function checkAssignments(rows: Assignment[], quotas?: Quotas) {
  const seen = new Set<string>();
  const groups = new Map<string, Assignment>();
  const counts = new Map<string, { dev: number; test: number }>();
  for (const row of rows) {
    if (seen.has(row.caseId)) throw new Error('重复的案例 ID ' + row.caseId);
    seen.add(row.caseId);
    for (const key of groupKeys(row)) {
      const previous = groups.get(key);
      if (previous && previous.split !== row.split)
        throw new Error('问题家族或项目场景跨集合：' + previous.caseId + ' / ' + row.caseId);
      groups.set(key, row);
    }
    const role = counts.get(row.roleId) ?? { dev: 0, test: 0 };
    role[row.split]++;
    counts.set(row.roleId, role);
  }
  if (quotas) {
    for (const [role, count] of counts) {
      if (count.dev !== quotas.devPerRole || count.test !== quotas.testPerRole)
        throw new Error('岗位划分数量与配额不符 ' + role);
    }
  }
}

// Consume each family/scenario list once, including links that connect two roles transitively.
function connectedGroups(rows: CaseGroup[]) {
  const membership = new Map<string, CaseGroup[]>();
  for (const row of rows) {
    for (const key of groupKeys(row)) {
      const members = membership.get(key) ?? [];
      members.push(row);
      membership.set(key, members);
    }
  }
  const visited = new Set<string>();
  const groups: CaseGroup[][] = [];
  for (const first of rows) {
    if (visited.has(first.caseId)) continue;
    const group = [first];
    visited.add(first.caseId);
    for (const row of group) {
      for (const key of groupKeys(row)) {
        for (const neighbor of membership.get(key) ?? []) {
          if (visited.has(neighbor.caseId)) continue;
          visited.add(neighbor.caseId);
          group.push(neighbor);
        }
        membership.delete(key);
      }
    }
    groups.push(group.sort(byId));
  }
  return groups;
}

export function proposeSplit(index: CaseGroup[], options: Quotas & { seed: number }): SplitPlan {
  const rows = caseIndexSchema.parse(index).sort(byId);
  const { seed, devPerRole, testPerRole } = splitPlanSchema
    .pick({ seed: true, devPerRole: true, testPerRole: true })
    .parse(options);
  const roles = [...new Set(rows.map((row) => row.roleId))].sort();
  for (const role of roles) {
    if (rows.filter((row) => row.roleId === role).length !== devPerRole + testPerRole) {
      throw new Error('岗位 ' + role + ' 的案例数与开发、测试配额之和不符');
    }
  }
  const ranked = connectedGroups(rows)
    .map((group) => ({
      group,
      counts: roles.map((role) => group.filter((row) => row.roleId === role).length),
      order: createHash('sha256')
        .update(JSON.stringify([seed, group.map((row) => row.caseId)]))
        .digest('hex'),
    }))
    .sort((left, right) => (left.order < right.order ? -1 : left.order > right.order ? 1 : 0));

  // Store one predecessor per reachable quota vector. Unselected groups go to the test set.
  type State = { counts: number[]; via?: { index: number; previous: State } };
  const initial: State = { counts: roles.map(() => 0) };
  const target = roles.map(() => devPerRole).join(',');
  const states = new Map<string, State>([[initial.counts.join(','), initial]]);
  for (const [index, group] of ranked.entries()) {
    if (states.has(target)) break;
    for (const previous of [...states.values()]) {
      const counts = previous.counts.map((n, i) => n + group.counts[i]!);
      const key = counts.join(',');
      if (counts.some((n) => n > devPerRole) || states.has(key)) continue;
      states.set(key, { counts, via: { index, previous } });
    }
  }
  let chosen = states.get(target);
  if (!chosen) throw new Error('保持问题家族和项目场景完整时无法满足配额');
  const dev = new Set<string>();
  while (chosen.via) {
    for (const row of ranked[chosen.via.index]!.group) dev.add(row.caseId);
    chosen = chosen.via.previous;
  }
  const assignments: Assignment[] = rows.map((row) => ({
    ...row,
    split: dev.has(row.caseId) ? 'dev' : 'test',
  }));
  checkAssignments(assignments, options);
  return { seed, devPerRole, testPerRole, assignments };
}
