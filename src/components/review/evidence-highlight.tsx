import type { ComponentProps } from 'react';
import type { VerificationVerdict } from '@/lib/review-status';
import { cn } from '@/lib/utils';

type Props = ComponentProps<'mark'> & { active?: boolean; verdict?: VerificationVerdict };
export function EvidenceHighlight({ active = false, verdict, className, ...props }: Props) {
  const neutral = verdict === 'insufficient_evidence' || verdict === 'withdraw';
  return (
    <mark
      data-active={active}
      className={cn(
        'text-foreground rounded-sm box-decoration-clone px-1',
        neutral ? 'bg-highlight-neutral' : 'bg-highlight',
        active && (neutral ? 'bg-highlight-neutral-active' : 'bg-highlight-active'),
        active && 'ring-highlight-ring ring-2',
        className,
      )}
      {...props}
    />
  );
}
