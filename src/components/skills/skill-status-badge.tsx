import { BookOpen, CircleAlert, CircleCheck, CircleDashed, MessageCircleCheck } from 'lucide-react';
import type { SkillStatus } from '@/lib/review-status';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';

const statuses = {
  unverified: {
    label: '待验证',
    icon: CircleDashed,
    color: 'text-status-unverified',
    background: 'bg-status-unverified-soft',
  },
  demonstrated: {
    label: '已展现',
    icon: MessageCircleCheck,
    color: 'text-status-demonstrated',
    background: 'bg-status-demonstrated-soft',
  },
  gap_found: {
    label: '发现缺口',
    icon: CircleAlert,
    color: 'text-status-gap',
    background: 'bg-status-gap-soft',
  },
  studied: {
    label: '补强待复测',
    icon: BookOpen,
    color: 'text-status-studied',
    background: 'bg-status-studied-soft',
  },
  reassessed: {
    label: '已复测',
    icon: CircleCheck,
    color: 'text-status-retested',
    background: 'bg-status-retested-soft',
  },
} satisfies Record<
  SkillStatus,
  { label: string; icon: typeof BookOpen; color: string; background: string }
>;

export const skillStatusLabel = (status: SkillStatus) => statuses[status].label;

export function SkillStatusIcon({
  status,
  decorative = false,
}: {
  status: SkillStatus;
  decorative?: boolean;
}) {
  const { icon: Icon, color, label } = statuses[status];
  return (
    <Icon
      className={cn('size-4', color)}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
    />
  );
}

export function SkillStatusBadge({ status }: { status: SkillStatus }) {
  const { color, background, label } = statuses[status];
  return (
    <Badge className={cn(color, background)}>
      <SkillStatusIcon status={status} decorative />
      {label}
    </Badge>
  );
}
