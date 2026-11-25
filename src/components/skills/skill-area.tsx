import { ChevronDown, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { formatDate } from '@/lib/date-format';
import type { SkillStatus } from '@/lib/review-status';
import { skillMapPath, type MapSection } from '@/lib/skill-map-view';
import { cn } from '@/lib/utils';
import { confirmedCount, countStatuses, SkillSegmentBar } from './route-progress';
import { SkillStatusBadge } from './skill-status-badge';

/**
 * One area of the skill map (O1-30): a foldable card whose summary shows how many of its skills
 * are demonstrated or reassessed and a segment per skill; the tiles open each skill's record.
 */
export function SkillArea({
  section,
  projectId,
  status,
  selected,
  index,
}: {
  section: MapSection;
  projectId: string;
  status?: SkillStatus;
  selected?: string;
  /** Route areas are numbered like the project page's route. */
  index?: number;
}) {
  const { all, shown } = section;
  const confirmed = confirmedCount(countStatuses(all.map((t) => t.status)));
  return (
    <details
      open={section.open}
      className="group rounded-card border-card-border bg-card shadow-card min-w-0 border"
    >
      <summary className="rounded-card flex cursor-pointer list-none items-center gap-3 p-4 sm:px-5">
        {index !== undefined && (
          <span className="bg-primary-soft text-primary-soft-foreground text-meta grid size-8 shrink-0 place-items-center rounded-full font-bold tabular-nums">
            {index}
          </span>
        )}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="text-title font-semibold wrap-anywhere">{section.title}</h3>
          <p className="text-caption text-muted-foreground tabular-nums">
            {confirmed} / {all.length} 项已展现或已复测
            {shown.length < all.length && ' · 筛选后显示 ' + shown.length + ' 项'}
          </p>
          <SkillSegmentBar skills={all} className="mt-1.5 sm:hidden" />
        </div>
        <SkillSegmentBar skills={all} className="max-sm:hidden" />
        <ChevronDown
          aria-hidden
          className="text-subtle-foreground size-4 shrink-0 group-open:rotate-180"
        />
      </summary>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-2 px-4 pb-4 sm:px-5 sm:pb-5">
        {shown.map((t) => (
          <li key={t.id}>
            <Link
              href={skillMapPath(projectId, status, t.id)}
              prefetch={false}
              aria-current={t.id === selected ? 'true' : undefined}
              className={cn(
                'rounded-item hover:border-primary grid h-full gap-2.5 border p-3',
                t.id === selected
                  ? 'border-primary bg-primary-soft'
                  : 'border-border-subtle bg-background',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-body font-semibold wrap-anywhere">{t.title}</h4>
                <ChevronRight aria-hidden className="text-subtle-foreground mt-1 size-4 shrink-0" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SkillStatusBadge status={t.status} />
                <span className="text-caption text-subtle-foreground">
                  {t.at ? formatDate(t.at) + ' · ' : ''}
                  {t.source}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
