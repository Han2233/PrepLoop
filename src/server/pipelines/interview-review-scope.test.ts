import { it, expect } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { createInterviewState, type InterviewTurn } from '../domain/interview-state';
import { reviewQuestionScope, retakeQuestionScope } from './interview-review-scope';
import { prepareReview } from './review/context';
import { validateFinding } from './review/validate-finding';

const base = await loadRoleConfig('backend');
const skillId = base.skills[0]!.topics[0]!.skillId;
const options = ['说明分工', '给出核对所需信息'].map((description, index) => ({
  skillId,
  criterionId: skillId + '.check' + (index + 1),
  description,
}));
const role = { ...base, criteria: [...base.criteria, ...options] };
const topic = {
  focus: '实施核对',
  skillIds: [skillId],
  practice: {
    approach: 'baseline' as const,
    recentQuestions: [],
    routeExercise: '说明自己负责哪步，怎样核对。',
  },
};
const main: InterviewTurn = {
  seq: 1,
  mainIndex: 0,
  parentSeq: null,
  followUpIndex: 0,
  question: '如何核对？',
  basis: null,
  questionTemplateId: null,
  call: null,
  answer: '我先看凭证。',
  targetCriterionIds: [],
  reviewScope: [],
  decision: null,
};
const probe: InterviewTurn = {
  ...main,
  seq: 2,
  parentSeq: 1,
  followUpIndex: 1,
  question: '哪个字段？',
};
const state = {
  ...createInterviewState(role, [topic]),
  session: { round: 'professional' as const },
  turns: [main, probe],
};
const ids = options.map((c) => c.criterionId);
it('recovers only the original exercise candidates for an unbound historical turn and its follow-up', () => {
  for (const turn of state.turns)
    expect(reviewQuestionScope(role, state, turn)).toEqual({ ids, mode: 'match_question' });
  expect(main.reviewScope).toEqual([]);
  expect(reviewQuestionScope(role, state, { ...main, reviewScope: undefined })).toEqual({});
  expect(reviewQuestionScope(role, state, { ...main, reviewScope: ['foreign'] })).toEqual({
    ids: [],
    mode: 'open',
  });
});
it('keeps open exchanges unscored even if a parent or later repetition contains an unrelated standard', () => {
  const open = { ...main, openQuestion: true };
  const session = { ...state, turns: [open, probe] };
  expect(reviewQuestionScope(role, session, open).mode).toBe('open');
  expect(reviewQuestionScope(role, session, probe).mode).toBe('open');
  expect(retakeQuestionScope(role, session, probe, ids)).toEqual({
    reviewScope: [],
    openQuestion: true,
  });
});
it('narrows a repeated question to the individually verified targets and never reopens the whole candidate list', () => {
  expect(retakeQuestionScope(role, state, main, [ids[1]!, 'foreign'])).toEqual({
    reviewScope: [ids[1]],
  });
  expect(retakeQuestionScope(role, state, main, ids)).toEqual({
    reviewScope: [],
    openQuestion: true,
  });
  expect(retakeQuestionScope(role, state, probe, [])).toEqual({
    reviewScope: [],
    openQuestion: true,
  });
  const pinned = { ...main, reviewScope: [ids[0]!] };
  expect(reviewQuestionScope(role, { ...state, turns: [pinned, probe] }, probe)).toEqual({
    ids: [ids[0]],
  });
});
it('requires the exact question alongside the candidate quote for reconstructed scopes and excludes knowledge scoring on open turns', () => {
  const context = (mode: 'match_question' | 'open') =>
    prepareReview(
      {
        revisionId: 'r',
        qaItemId: 'q',
        roleId: role.roleId,
        roleConfigVersion: role.version,
        rubricVersion: role.rubricVersion,
        resume: null,
        jobDescription: null,
        skillIds: [skillId],
        questionUtteranceIds: ['question'],
        answerUtteranceIds: ['answer'],
        utterances: [
          {
            revisionId: 'r',
            utteranceId: 'question',
            speakerRole: 'interviewer',
            text: main.question,
          },
          { revisionId: 'r', utteranceId: 'answer', speakerRole: 'candidate', text: main.answer! },
        ],
      },
      role,
      [],
      undefined,
      mode,
    );
  const draft = {
    skillId,
    criterionId: ids[1]!,
    claim: '先查凭证',
    evidence: [{ utteranceId: 'answer', quote: '凭证' }],
    issueType: null,
    suggestion: null,
    passageIds: [],
  };
  expect(validateFinding(context('match_question'), draft).finding).toBeNull();
  expect(
    validateFinding(context('match_question'), { ...draft, questionQuote: main.question }).finding,
  ).toBeTruthy();
  expect(
    validateFinding(context('open'), {
      ...draft,
      issueType: 'missing_project_detail',
      suggestion: '补全另一部分',
    }).finding,
  ).toBeNull();
});
