import type { IssueType, VerificationVerdict } from '../../lib/review-status';

const actions = {
  knowledge_gap: 'learn',
  unclear_expression: 're_answer',
  missing_project_detail: 'supply_facts',
  insufficient_context: 'clarify',
} as const satisfies Record<IssueType, string>;

export function reviewAction(verdict: VerificationVerdict, issueType: IssueType | null) {
  if (issueType === null || verdict === 'withdraw' || verdict === 'insufficient_evidence')
    return null;
  return actions[issueType];
}
