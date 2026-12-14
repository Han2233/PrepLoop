import { History, ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { skillMapPath } from '@/lib/skill-map-view';
import { comparisonPath } from '@/lib/answer-comparison';
import { formatDate } from '@/lib/date-format';
import { skillStatusLabel } from '@/components/skills/skill-status-badge';
import type { SkillStatus } from '@/lib/review-status';

export function Growth({
  projectId,
  milestones,
  latestPair,
  completed,
  reviewed,
}: {
  projectId: string;
  milestones: { skillId: string; title: string; status: SkillStatus; at: Date }[];
  latestPair?: { qaItemId: string; reviewId: string };
  completed: number;
  reviewed: number;
}) {
  if (!completed && !reviewed && !milestones.length) return null;
  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <History aria-hidden className="text-primary-soft-foreground size-5" />
          我的成长记录
        </h2>
        <span className="text-caption text-muted-foreground tabular-nums">
          已学完 {completed} 节短课 · 已复盘 {reviewed} 场
        </span>
      </div>
      {milestones.length > 0 && (
        <ul className="divide-border-subtle divide-y">
          {milestones.map((m) => (
            <li key={m.skillId}>
              <Link
                className="text-meta hover:bg-muted flex items-center justify-between gap-2 rounded-lg py-2"
                href={skillMapPath(projectId, undefined, m.skillId)}
              >
                <span className="grid min-w-0 gap-1 wrap-anywhere">
                  <span className="font-medium">{m.title}</span>
                  <span className="text-caption text-muted-foreground">
                    {formatDate(m.at)} ·{' '}
                    {m.status === 'unverified'
                      ? '已学完短课，等你用回答验证'
                      : skillStatusLabel(m.status)}
                  </span>
                </span>
                <span className="text-primary-soft-foreground flex shrink-0 items-center">
                  看记录
                  <ArrowUpRight aria-hidden className="size-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {latestPair && (
        <Link
          className="text-meta text-primary-soft-foreground hover:underline"
          href={comparisonPath(projectId, latestPair.qaItemId, latestPair.reviewId)}
        >
          对照最近一次复测和原先的回答
        </Link>
      )}
    </Card>
  );
}
