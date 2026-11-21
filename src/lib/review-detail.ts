import type { SupplementSource } from './fact-supplement';
import type { AnswerEvidence, IssueType, VerificationVerdict } from './review-status';

export function reviewPath(projectId: string, reviewId: string) {
  return '/projects/' + projectId + '/reviews/' + reviewId;
}

export interface ReportFinding {
  id: string;
  verdict: VerificationVerdict;
  claim: string;
  issueType: IssueType | null;
  skill: string | null;
  criterion: string | null;
  criterionId?: string | null;
  demonstration?: { premise: string; steps: string; result: string };
  evidence: AnswerEvidence[];
  sources: { id: string; title: string; url: string; text: string }[];
  reason: string | null;
  action: { type: 'learn' | 're_answer' | 'supply_facts' | 'clarify'; instruction: string } | null;
}
export interface ReportQuestion {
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
export function feedbackGroup(f: ReportFinding) {
  if (f.verdict === 'withdraw') return 'withdrawn';
  if (f.verdict === 'insufficient_evidence' || f.issueType === 'insufficient_context')
    return 'clarify';
  return f.issueType === null ? 'demonstrated' : 'practice';
}
export const questionName = (q: ReportQuestion) =>
  '主问题 ' + q.main + (q.followUp ? ' · 追问 ' + q.followUp : '');
