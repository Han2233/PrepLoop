import type { IssueType, VerificationVerdict } from '../../lib/review-status';

export const actionTypes = ['learn', 're_answer', 'supply_facts', 'clarify'] as const;
export type ActionType = (typeof actionTypes)[number];

/** One kept finding with a follow-up action, in the order the review lists its questions. */
export type ActionFinding = {
  findingId: string;
  questionId: string;
  skillId: string;
  activity: ActionType;
};
/** A follow-up action as the learner sees it: one per skill for study, one per finding otherwise. */
export type ActionGroup = {
  key: string;
  activity: ActionType;
  skillId: string;
  findingIds: string[];
  questionIds: string[];
};
export type RouteSkillArea = { title: string; skills: { skillId: string; title: string }[] };
export type RankedAction = ActionGroup & { reason: string | null };

export function actionKey(activity: ActionType, skillId: string, findingId: string) {
  return activity === 'learn' ? 'learn:' + skillId : activity + ':' + findingId;
}

/**
 * Merges a review's follow-up actions (O1-17): every study suggestion for one skill becomes a
 * single action, so the review offers one lesson per skill. Re-answering, adding experience and
 * clarifying stay tied to their own finding. Groups keep the order of their first finding.
 */
export function groupActions(findings: readonly ActionFinding[]): ActionGroup[] {
  const groups = new Map<string, ActionGroup>();
  for (const f of findings) {
    const key = actionKey(f.activity, f.skillId, f.findingId);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        key,
        activity: f.activity,
        skillId: f.skillId,
        findingIds: [f.findingId],
        questionIds: [f.questionId],
      });
      continue;
    }
    group.findingIds.push(f.findingId);
    if (!group.questionIds.includes(f.questionId)) group.questionIds.push(f.questionId);
  }
  return [...groups.values()];
}

/**
 * Skills a retake answer showed again with nothing left to work on: a kept positive finding for
 * the skill and no kept finding of any issue type. A skill the retake review did not evaluate is
 * not filled, since not mentioning a gap is no evidence that it closed.
 */
export function filledSkills(
  findings: readonly {
    skillId: string;
    verdict: VerificationVerdict;
    issueType: IssueType | null;
  }[],
) {
  const kept = findings.filter((f) => f.verdict === 'keep' || f.verdict === 'revise');
  const open = new Set(kept.filter((f) => f.issueType !== null).map((f) => f.skillId));
  return new Set(
    kept.filter((f) => f.issueType === null && !open.has(f.skillId)).map((f) => f.skillId),
  );
}

/**
 * The order used before the planner has ranked a review, and for anything it left out: route
 * skills first in route order, then studying before re-answering, adding experience and
 * clarifying, then the order of the questions.
 */
export function routeOrder(
  groups: readonly ActionGroup[],
  route: readonly RouteSkillArea[] | null,
) {
  const position = new Map<string, number>();
  route?.forEach((area, a) =>
    area.skills.forEach((s, i) => {
      if (!position.has(s.skillId)) position.set(s.skillId, a * 100 + i);
    }),
  );
  return groups
    .map((group, index) => ({ group, index }))
    .sort(
      (x, y) =>
        (position.get(x.group.skillId) ?? Infinity) - (position.get(y.group.skillId) ?? Infinity) ||
        actionTypes.indexOf(x.group.activity) - actionTypes.indexOf(y.group.activity) ||
        x.index - y.index,
    )
    .map(({ group }) => group);
}

/** The planner's order with its reasons; groups it did not rank follow in route order. */
export function rankActions(
  groups: readonly ActionGroup[],
  plan: readonly { key: string; reason: string }[] | null,
  route: readonly RouteSkillArea[] | null,
): RankedAction[] {
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const ranked: RankedAction[] = [];
  for (const { key, reason } of plan ?? []) {
    const group = byKey.get(key);
    if (!group) continue;
    byKey.delete(key);
    ranked.push({ ...group, reason });
  }
  const rest = routeOrder(
    groups.filter((g) => byKey.has(g.key)),
    route,
  );
  return [...ranked, ...rest.map((g) => ({ ...g, reason: null }))];
}

/**
 * Whether a merged action is still to do. Each finding's learning task is pending, completed
 * (an added experience or clarification was analysed) or resolved (a retake filled the gap);
 * reviews published before learning tasks existed have none and stay to do.
 */
export function actionState(
  group: Pick<ActionGroup, 'findingIds'>,
  taskStatus: ReadonlyMap<string, string>,
): 'pending' | 'resolved' | 'completed' {
  const statuses = group.findingIds.map((id) => taskStatus.get(id) ?? 'pending');
  if (statuses.some((s) => s === 'pending')) return 'pending';
  return statuses.every((s) => s === 'resolved') ? 'resolved' : 'completed';
}
