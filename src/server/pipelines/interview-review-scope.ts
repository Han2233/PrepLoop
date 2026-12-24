import type { RoleConfig } from '../content/role-config';
import type { InterviewState, InterviewTurn } from '../domain/interview-state';
import { interviewTopicCriteria } from './interview-step';

export type ReviewScopeMode = 'open' | 'match_question';
type Scope = { ids?: string[]; mode?: ReviewScopeMode };

const open: Scope = { ids: [], mode: 'open' };

// Absent scope predates scoped review. An empty list, in contrast, must never
// become the entire role rubric. Do not rewrite turns or trust unrelated plans.
export function reviewQuestionScope(
  role: RoleConfig,
  state: InterviewState,
  turn?: InterviewTurn,
): Scope {
  if (!turn || state.session?.round === 'hr') return {};
  const main =
    turn.parentSeq === null
      ? turn
      : state.turns.find(
          (t) => t.seq === turn.parentSeq && t.mainIndex === turn.mainIndex && t.parentSeq === null,
        );
  if (turn.openQuestion || main?.openQuestion) return open;
  if (turn.reviewScope === undefined && main?.reviewScope === undefined) return {};
  const topic = state.plan[turn.mainIndex];
  if (!main || !topic) return open;
  const candidates = interviewTopicCriteria(role, topic).map((c) => c.criterionId);
  const selected = main.reviewScope?.length ? main.reviewScope : main.targetCriterionIds;
  if (selected.length || turn.reviewScope?.length) {
    const ids = candidates.filter(
      (id) =>
        (!selected.length || selected.includes(id)) &&
        (!turn.reviewScope?.length || turn.reviewScope.includes(id)),
    );
    return ids.length ? { ids } : open;
  }
  // Only a recorded exercise supplies a bounded list to re-match. Accept
  // nothing on the strength of the saved topic or the candidate's answer alone.
  if (state.retake || !topic.practice?.routeExercise || !candidates.length) return open;
  return { ids: candidates, mode: 'match_question' };
}

export function retakeQuestionScope(
  role: RoleConfig,
  state: InterviewState,
  turn: InterviewTurn | undefined,
  verifiedIds: string[],
) {
  const scope = reviewQuestionScope(role, state, turn);
  if (scope.ids === undefined) return {};
  const ids =
    scope.mode === 'match_question'
      ? scope.ids.filter((id) => verifiedIds.includes(id))
      : scope.ids;
  // A report produced by an older verifier may have retained conflicting
  // candidates. Its initial order cannot tell us which one the question asked.
  return ids.length && (scope.mode !== 'match_question' || ids.length === 1)
    ? { reviewScope: ids }
    : { reviewScope: [], openQuestion: true as const };
}
