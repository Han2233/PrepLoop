import type { InterviewState, InterviewTurn } from './interview-state';

export function materialOpportunity(state: InterviewState): boolean {
  const session = state.session;
  if (
    !session?.minutes ||
    session.minutes < 30 ||
    (session.round !== 'professional' && session.round !== 'combined') ||
    state.guidedPractice ||
    state.retake ||
    state.turns.some((turn) => !!turn.material)
  )
    return false;

  // If an earlier task did not use material, another suitable task may still use it.
  const topic = state.plan[state.mainIndex];
  return (
    state.mainIndex > 0 &&
    (topic?.angle === 'practice' ||
      topic?.angle === 'diagnosis' ||
      topic?.angle === 'scenario' ||
      topic?.angle === 'tradeoff' ||
      topic?.practice?.approach === 'apply')
  );
}

export function materialForTurn(state: InterviewState, turn: InterviewTurn | undefined) {
  return turn?.material ?? state.turns.find(({ seq }) => seq === turn?.parentSeq)?.material;
}
