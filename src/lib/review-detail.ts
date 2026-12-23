import type { SupplementSource } from './fact-supplement';
import type { AnswerEvidence, IssueType, VerificationVerdict } from './review-status';

export function reviewPath(projectId: string, reviewId: string) {
  return '/projects/' + projectId + '/reviews/' + reviewId;
}

export interface ReportFinding {
  id: string;
  verdict: VerificationVerdict;
  materialUnverified?: true;
  claim: string;
  issueType: IssueType | null;
  skill: string | null;
  skillId?: string | null;
  criterion: string | null;
  criterionId?: string | null;
  demonstration?: { premise: string; steps: string; result: string };
  evidence: AnswerEvidence[];
  sources: { id: string; title: string; url: string; text: string }[];
  reason: string | null;
  action: { type: 'learn' | 're_answer' | 'supply_facts' | 'clarify'; instruction: string } | null;
}
export interface ReportQuestion {
  material?: string;
  supplements?: SupplementSource[];
  id: string;
  main: number;
  followUp: number;
  focus: string | null;
  questionIds: string[];
  answerIds: string[];
  answered: boolean;
  original?: { reviewId: string; qaItemId: string };
  criteria?: { criterionId: string; description: string }[];
  findings: ReportFinding[];
}
export type SpeechRange = { startMs: number; endMs: number; precision: 'segment' | 'chunk' };
export interface ReportSpeech {
  range?: SpeechRange | null;
  audioId?: string;
  id: string;
  role: string;
  text: string;
}
export const actionLabels = {
  learn: '针对性学习',
  re_answer: '重新回答',
  supply_facts: '补充我的经历',
  clarify: '补充或澄清',
};
/** Verb phrases naming each follow-up action in the review overview (O1-29). */
export const actionButtonLabels = {
  learn: '开始短课',
  re_answer: '重新回答',
  supply_facts: '补充我的经历',
  clarify: '补充或澄清',
};
export type FeedbackGroup = 'withdrawn' | 'unverified' | 'clarify' | 'demonstrated' | 'practice';
/** The groups a review counts, most pressing first; withdrawn drafts are never counted. */
export const shownGroups = ['practice', 'clarify', 'demonstrated'] as const;
export type ShownGroup = (typeof shownGroups)[number];
export function feedbackGroup(
  f: Pick<ReportFinding, 'verdict' | 'issueType' | 'materialUnverified'>,
): FeedbackGroup {
  if (f.materialUnverified) return 'unverified';
  if (f.verdict === 'withdraw') return 'withdrawn';
  if (f.verdict === 'insufficient_evidence' || f.issueType === 'insufficient_context')
    return 'clarify';
  return f.issueType === null ? 'demonstrated' : 'practice';
}
/** How many kept findings of one question fall in each group, most pressing first (O1-29). */
export function questionGroups(question: Pick<ReportQuestion, 'findings'>) {
  return shownGroups
    .map((group) => ({
      group,
      count: question.findings.filter((f) => feedbackGroup(f) === group).length,
    }))
    .filter(({ count }) => count > 0);
}
/** The first finding of a group in question order, which the overview's count tiles open. */
export function firstFindingOf(questions: ReportQuestion[], group: ShownGroup) {
  return questions.flatMap((q) => q.findings).find((f) => feedbackGroup(f) === group);
}
/**
 * One follow-up action of a review as the learner sees it (O1-17): study suggestions for a skill
 * are merged into one; `reason` is the learning planner's reason for its place in the order.
 */
export type ReviewActionItem = {
  key: string;
  activity: NonNullable<ReportFinding['action']>['type'];
  findingIds: string[];
  questionIds: string[];
  reason: string | null;
  state: 'pending' | 'resolved' | 'completed';
};
/** Whether the follow-up actions are in the planner's order yet. */
export type ActionRanking = 'planned' | 'pending' | 'unavailable';
export const questionName = (q: ReportQuestion) =>
  '主问题 ' + q.main + (q.followUp ? ' · 追问 ' + q.followUp : '');
