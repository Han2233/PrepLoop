import { Braces, MessageSquareText, BriefcaseBusiness, CircleHelp } from 'lucide-react';
import type { IssueType, VerificationVerdict } from '@/lib/review-status';
import { Badge } from '../ui/badge';

const issues = {
  knowledge_gap: {
    label: '知识缺口',
    icon: Braces,
    colors: 'bg-issue-knowledge-soft text-issue-knowledge',
  },
  unclear_expression: {
    label: '表达不清',
    icon: MessageSquareText,
    colors: 'bg-issue-expression-soft text-issue-expression',
  },
  missing_project_detail: {
    label: '项目细节不足',
    icon: BriefcaseBusiness,
    colors: 'bg-issue-detail-soft text-issue-detail',
  },
  insufficient_context: {
    label: '上下文不足',
    icon: CircleHelp,
    colors: 'bg-issue-context-soft text-issue-context',
  },
} satisfies Record<IssueType, { label: string; icon: typeof Braces; colors: string }>;

export function IssueTypeBadge({
  type,
  verdict,
}: {
  type: IssueType;
  verdict?: VerificationVerdict;
}) {
  const { label, icon: Icon, colors } = issues[type];
  const neutral = verdict === 'insufficient_evidence' || verdict === 'withdraw';
  return (
    <Badge className={neutral ? 'bg-issue-context-soft text-issue-context' : colors}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}
