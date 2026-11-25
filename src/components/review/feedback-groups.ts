import {
  BookOpen,
  CheckCheck,
  CircleHelp,
  PenLine,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import type { ReportFinding, ShownGroup } from '@/lib/review-detail';

/** How each feedback group looks wherever a review counts or marks it (O1-29). */
export const groupStyles = {
  demonstrated: {
    label: '已展现',
    icon: CheckCheck,
    ink: 'text-status-demonstrated',
    soft: 'bg-status-demonstrated-soft',
    hover: 'enabled:hover:border-status-demonstrated',
  },
  practice: {
    label: '待练习',
    icon: PenLine,
    ink: 'text-status-gap',
    soft: 'bg-status-gap-soft',
    hover: 'enabled:hover:border-status-gap',
  },
  clarify: {
    label: '待澄清',
    icon: CircleHelp,
    ink: 'text-status-unverified',
    soft: 'bg-status-unverified-soft',
    hover: 'enabled:hover:border-status-unverified',
  },
} satisfies Record<
  ShownGroup,
  { label: string; icon: LucideIcon; ink: string; soft: string; hover: string }
>;

export const actionIcons = {
  learn: BookOpen,
  re_answer: RotateCcw,
  supply_facts: PenLine,
  clarify: CircleHelp,
} satisfies Record<NonNullable<ReportFinding['action']>['type'], LucideIcon>;
