import type { MainQuestion } from '../agents/interviewer/schema';
import { remainingTime, type InterviewState } from './interview-state';

/** Never prepare a question about a person's contribution before hearing them out. */
export function nextIndependentTopic(state: InterviewState) {
  const next = state.plan[state.mainIndex + 1];
  if (
    state.status !== 'awaiting_answer' ||
    state.followUpIndex ||
    !state.session?.minutes ||
    state.session.minutes < 15 ||
    !['combined', 'professional'].includes(state.session.round) ||
    state.retake ||
    state.materialInterview ||
    state.guidedPractice ||
    !next?.angle ||
    next.practice?.personalSkillId ||
    next.practice?.format === 'experience' ||
    !['practice', 'scenario', 'diagnosis', 'tradeoff'].includes(next.angle) ||
    remainingTime(state) < 120_000
  )
    return;
  return { ...state, status: 'asking' as const, mainIndex: state.mainIndex + 1 };
}

const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');

/** Disqualify an outdated preview before waiting for generation or verification. */
export function canUseIndependentDraft(state: InterviewState) {
  const last = state.turns.at(-1);
  if (
    state.status !== 'asking' ||
    state.followUpIndex ||
    !last?.answer ||
    last.decision?.applied !== 'next_question' ||
    state.mainIndex !== last.mainIndex + 1 ||
    (last.decision.proposal?.decision === 'next_question' &&
      last.decision.proposal.continuationQuote)
  )
    return false;
  const focus = normalize(state.plan[state.mainIndex]!.focus);
  for (const turn of state.turns) {
    if (turn.mainIndex !== last.mainIndex) continue;
    if (
      !turn.answer ||
      /没(?:有)?(?:参与|负责|做过|接触|经手)|不是我|同事(?:做|负责)|不(?:清楚|记得|了解|知道)|记不清|更正|说错|换个话题|不方便/u.test(
        turn.answer,
      )
    )
      return false;
    const answer = normalize(turn.answer);
    if (focus.length >= 4 && answer.includes(focus)) return false;
  }
  return true;
}

export function fitsExchange(state: InterviewState, draft: MainQuestion) {
  if (
    !canUseIndependentDraft(state) ||
    draft.basis ||
    /你(?:刚|之前|前面|提到|说过)|刚才你|照你|按照你/u.test(draft.question)
  )
    return false;
  const last = state.turns.at(-1)!;
  const question = normalize(draft.question);
  const phrases = new Set<string>();
  for (let i = 0; i + 4 <= question.length; i++) phrases.add(question.slice(i, i + 4));
  for (const turn of state.turns) {
    if (normalize(turn.question) === question) return false;
    if (turn.mainIndex !== last.mainIndex) continue;
    const answer = normalize(turn.answer!);
    // Repeated substantive wording may mean they answered the next question already.
    let common = 0;
    for (const phrase of phrases) if (answer.includes(phrase) && ++common >= 3) return false;
  }
  return true;
}
