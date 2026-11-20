import { CircleCheck, CircleMinus, Undo2 } from 'lucide-react';
import type { VerificationVerdict } from '@/lib/review-status';
import { cn } from '@/lib/utils';

const verdicts = {
  keep: { label: '已核验', icon: CircleCheck, color: 'text-success' },
  revise: { label: '已核验（已修正）', icon: CircleCheck, color: 'text-success' },
  insufficient_evidence: {
    label: '信息不足 · 不作负面判断',
    icon: CircleMinus,
    color: 'text-muted-foreground',
  },
  withdraw: { label: '已撤回', icon: Undo2, color: 'text-muted-foreground' },
} satisfies Record<VerificationVerdict, { label: string; icon: typeof CircleCheck; color: string }>;

export function VerdictLabel({
  verdict,
  showWithdrawn = false,
}: {
  verdict: VerificationVerdict;
  showWithdrawn?: boolean;
}) {
  if (verdict === 'withdraw' && !showWithdrawn) return null;
  const { icon: Icon, label, color } = verdicts[verdict];
  return (
    <span className={cn('text-caption inline-flex items-center gap-1.5 font-medium', color)}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}
