import type { SkillStatus } from '@/lib/review-status';
import { cn } from '@/lib/utils';
import { SkillStatusIcon, skillStatusLabel } from './skill-status-badge';

// Ring segments follow the order a skill moves towards confirmation; unverified stays as track.
const ringOrder = ['reassessed', 'demonstrated', 'studied', 'gap_found'] as const;
const legendOrder: SkillStatus[] = [
  'unverified',
  'gap_found',
  'studied',
  'demonstrated',
  'reassessed',
];
const strokes: Record<(typeof ringOrder)[number], string> = {
  reassessed: 'stroke-status-retested',
  demonstrated: 'stroke-status-demonstrated',
  studied: 'stroke-status-studied',
  gap_found: 'stroke-status-gap',
};
const fills: Record<SkillStatus, string> = {
  unverified: 'bg-track',
  demonstrated: 'bg-status-demonstrated',
  gap_found: 'bg-status-gap',
  studied: 'bg-status-studied',
  reassessed: 'bg-status-retested',
};

export function countStatuses(statuses: readonly SkillStatus[]) {
  const counts = Object.fromEntries(legendOrder.map((s) => [s, 0])) as Record<SkillStatus, number>;
  for (const status of statuses) counts[status]++;
  return counts;
}

/** Skills confirmed by an answer: demonstrated in an interview or reassessed after study. */
export const confirmedCount = (counts: Record<SkillStatus, number>) =>
  counts.demonstrated + counts.reassessed;

/**
 * The route's skills as a ring split by status, with a legend (O1-22). Counts come from verified
 * records only; course completion and the skill feedback cycle are independent.
 */
export function RouteProgressRing({
  statuses,
  completedLessons,
  compact = false,
  summaryOnly = false,
  unit = '项技能',
}: {
  statuses: readonly SkillStatus[];
  completedLessons?: number;
  compact?: boolean;
  summaryOnly?: boolean;
  unit?: string;
}) {
  const counts = countStatuses(statuses);
  const total = statuses.length;
  const confirmed = confirmedCount(counts);
  // Each present status as a ring segment, starting where the previous one ended.
  const segments = ringOrder
    .filter((status) => counts[status] > 0 && total > 0)
    .map((status) => ({ status, length: (counts[status] / total) * 100 }))
    .map((segment, i, all) => ({
      ...segment,
      start: all.slice(0, i).reduce((sum, s) => sum + s.length, 0),
    }));
  const ring = (
    <div
      role="img"
      aria-label={
        '路线共 ' +
        total +
        ' ' +
        unit +
        '，' +
        legendOrder.map((s) => skillStatusLabel(s) + ' ' + counts[s]).join('，')
      }
      className={cn(
        'relative grid shrink-0 place-items-center',
        summaryOnly ? 'size-16 lg:size-20' : 'size-28 sm:size-36',
      )}
    >
      <svg viewBox="0 0 120 120" aria-hidden className="absolute inset-0 size-full -rotate-90">
        <circle cx="60" cy="60" r="52" className="stroke-track fill-none" strokeWidth="11" />
        {segments.map(({ status, length, start }) => (
          <circle
            key={status}
            cx="60"
            cy="60"
            r="52"
            pathLength="100"
            strokeWidth="11"
            className={cn('fill-none', strokes[status])}
            strokeDasharray={`${Math.max(length - 1.2, 0.4)} 100`}
            strokeDashoffset={-start}
          />
        ))}
      </svg>
      <span className="grid justify-items-center text-center" aria-hidden>
        <span
          className={cn(
            'leading-none font-bold tabular-nums',
            summaryOnly ? 'text-title' : 'text-heading',
          )}
        >
          {confirmed}
          <span
            className={cn(
              'text-muted-foreground font-semibold',
              summaryOnly ? 'text-caption' : 'text-meta',
            )}
          >
            {' '}
            / {total}
          </span>
        </span>
        {!summaryOnly && (
          <span className="text-caption text-muted-foreground mt-1">已展现或已复测</span>
        )}
      </span>
    </div>
  );
  if (summaryOnly) return ring;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:gap-x-6">
      {ring}
      <ul className="grid min-w-0 gap-1" aria-label="技能状态">
        {legendOrder.map((status) => (
          <li key={status} className="text-caption sm:text-meta flex items-center gap-1.5">
            <SkillStatusIcon status={status} decorative />
            <span className="flex-1">{skillStatusLabel(status)}</span>
            <span className="font-semibold tabular-nums">{counts[status]}</span>
          </li>
        ))}
      </ul>
      <p className={compact ? 'sr-only' : 'text-caption text-subtle-foreground col-span-full'}>
        {!!completedLessons && (
          <span className="text-foreground mb-1 block font-medium">
            已学完 {completedLessons} 节短课
          </span>
        )}
        完成短课不等于掌握，需要复测确认
      </p>
    </div>
  );
}

/** One segment per skill, coloured by its status, for a route area (O1-22). */
export function SkillSegmentBar({
  skills,
  className,
}: {
  skills: readonly { title: string; status: SkillStatus }[];
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={skills.map((s) => s.title + '：' + skillStatusLabel(s.status)).join('，')}
      className={cn('flex w-28 shrink-0 gap-0.5', className)}
    >
      {skills.map((skill, i) => (
        <span key={i} className={cn('h-2 flex-1 rounded-full', fills[skill.status])} />
      ))}
    </span>
  );
}

const dutyLabels = {
  confirmed: '已有回答证据',
  needs_evidence: '答过待补',
  unpracticed: '未练',
  missing: '缺可练题',
} as const;

export function CoreDutyRing({
  duties,
  summaryOnly,
}: {
  duties: readonly { title: string; status: keyof typeof dutyLabels }[];
  summaryOnly?: boolean;
}) {
  return (
    <details className="min-w-0">
      <summary className="text-caption text-muted-foreground flex w-fit cursor-pointer list-none items-center gap-2">
        <RouteProgressRing
          summaryOnly
          unit="项核心职责"
          statuses={duties.map(({ status }) =>
            status === 'confirmed' ? 'demonstrated' : 'unverified',
          )}
        />
        {!summaryOnly && '查看核心职责'}
      </summary>
      <ul className="text-caption text-muted-foreground mt-2 grid gap-1">
        {duties.map(({ title, status }) => (
          <li key={title} className="flex justify-between gap-2">
            <span className="wrap-anywhere">{title}</span>
            <span className="shrink-0">{dutyLabels[status]}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
