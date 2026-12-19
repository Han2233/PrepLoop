import { Activity, ChevronRight, Map as MapIcon, History, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { SkillStatusIcon } from '@/components/skills/skill-status-badge';
import {
  confirmedCount,
  countStatuses,
  RouteProgressRing,
} from '@/components/skills/route-progress';
import { cn } from '@/lib/utils';
import type { SkillStatus } from '@/lib/review-status';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import type { intakeStatus } from '@/server/services/project-intake';
import type { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { retryPreparationIntake } from '../intake-actions';

export function Planning({
  id,
  goal,
  job,
  updating = false,
}: {
  id: string;
  goal: string;
  job: Awaited<ReturnType<typeof intakeStatus>>;
  updating?: boolean;
}) {
  const retry = !job || job.status === 'failed' || job.status === 'cancelled';
  return (
    <Card id="preparation" className="mx-auto grid w-full max-w-2xl gap-5 py-8">
      <Activity aria-hidden className="text-primary size-7" />
      <h2 className="text-heading font-semibold">
        {updating ? '更新准备路线' : '正在准备你的练习路线'}
      </h2>
      {goal && (
        <blockquote className="border-primary-soft text-body line-clamp-4 border-l-2 pl-3">
          {goal}
        </blockquote>
      )}
      {retry ? (
        <JobProgress
          status="failed"
          step="生成未完成"
          errorCode={job?.lastError}
          reason={
            updating ? '新版资料已保存。请重试以开始新练习。' : '目标和资料已保存，可以从这里重试。'
          }
          action={
            <form action={retryPreparationIntake.bind(null, id)}>
              <Button type="submit">{updating ? '重试更新' : '重新生成'}</Button>
            </form>
          }
        />
      ) : (
        <>
          <JobProgress
            status={job.status === 'queued' ? 'queued' : 'running'}
            step={
              updating
                ? '按新资料准备考点'
                : job.status === 'queued'
                  ? '等待规划任务开始'
                  : '正在梳理岗位方向、练习顺序和评价要点'
            }
            waiting={<QueueNote jobId={job.id} />}
          />
          {!updating && <RefreshWhilePending />}
        </>
      )}
      {updating && (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="soft">
            <Link href={'/projects/' + id + '/interviews'}>模拟面试</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href={'/projects/' + id + '/reviews'}>查看复盘</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href={'/projects/' + id + '/history'}>练习记录</Link>
          </Button>
        </div>
      )}
    </Card>
  );
}

type Topic = ReturnType<typeof projectCurriculum>['areas'][number]['topics'][number];

export function TopicDetails({
  projectId,
  topic,
  note,
}: {
  projectId: string;
  topic: Topic;
  note?: string;
}) {
  return (
    <footer className="border-raised-border text-meta text-muted-foreground flex flex-wrap items-start justify-between gap-3 border-t pt-4">
      <details key={topic.skillId} className="group min-w-0">
        <summary className="hover:text-primary flex w-fit cursor-pointer list-none items-center gap-1">
          查看评价要点
          <span className="sr-only">（可能含参考答案）</span>
          <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 wrap-anywhere">
          {topic.criteria.map((c, k) => (
            <li key={k}>{c}</li>
          ))}
        </ul>
      </details>
      <Link
        className="hover:text-primary inline-flex items-center gap-1"
        href={
          '/projects/' +
          projectId +
          '/skills?skill=' +
          encodeURIComponent(topic.skillId) +
          '#skill-record'
        }
      >
        <History aria-hidden className="size-4" />
        {note || '查看技能记录'}
      </Link>
    </footer>
  );
}

export function GeneratedRoute({
  projectId,
  snapshot,
  areas,
  recommendedSkill,
  states,
  completedLessons,
}: {
  projectId: string;
  snapshot: ReturnType<typeof snapshotSchema.parse>;
  areas: ReturnType<typeof projectCurriculum>['areas'];
  recommendedSkill?: string;
  states: Record<string, { status: SkillStatus; unavailable?: boolean }>;
  completedLessons?: number;
}) {
  const { plan, bank, matching } = snapshot;
  const source = bank
    ? matching
      ? '先按目标规划，再匹配' + bank.name + '资料'
      : '参考' + bank.name + '题库'
    : '由 AI 按目标独立规划';
  const status = (t: Topic) => states[t.skillId]?.status ?? 'unverified';
  const home = '/projects/' + projectId;
  return (
    <Card
      id="preparation"
      aria-labelledby="route-title"
      className="grid min-w-0 scroll-mt-4 gap-2 p-3 lg:p-5"
    >
      <header className="flex items-center justify-between gap-1">
        <div className="grid gap-1">
          <h2 id="route-title" className="text-title font-bold">
            准备路线
          </h2>
          <Link
            href={home + '/skills'}
            className="text-primary-soft-foreground text-meta inline-flex min-h-6 items-center gap-1 hover:underline"
          >
            <MapIcon aria-hidden className="size-4" />
            技能地图
          </Link>
        </div>
        <RouteProgressRing summaryOnly statuses={areas.flatMap((a) => a.topics.map(status))} />
      </header>
      <nav aria-labelledby="route-title">
        <ol className="divide-border-subtle divide-y">
          {areas.map((area) => (
            <li
              key={area.areaId}
              className="grid gap-1 py-2"
              id={area.areaId === 'personal' ? 'personal-topics' : undefined}
            >
              <div className="text-caption text-subtle-foreground flex items-center justify-between gap-2 px-1 pb-1">
                <h3 className="font-semibold wrap-anywhere">{area.title}</h3>
                <span className="shrink-0 tabular-nums">
                  {confirmedCount(countStatuses(area.topics.map(status)))} / {area.topics.length}
                  <span className="sr-only"> 项已展现或已复测</span>
                </span>
              </div>
              {area.topics.map((t) => {
                const current = t.skillId === recommendedSkill;
                return (
                  <Link
                    key={t.skillId}
                    href={home + '?skill=' + encodeURIComponent(t.skillId)}
                    aria-current={current ? 'true' : undefined}
                    className={cn(
                      'rounded-item text-meta lg:text-body flex min-h-10 items-center gap-2 px-2 py-2 lg:px-3',
                      current
                        ? 'bg-primary-soft text-primary-soft-foreground font-semibold'
                        : 'hover:bg-muted font-medium',
                    )}
                  >
                    <span className="shrink-0">
                      <SkillStatusIcon status={status(t)} />
                    </span>
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {t.title}
                      {states[t.skillId]?.unavailable && (
                        <span className="text-caption">（未启用）</span>
                      )}
                    </span>
                    {current && <ChevronRight aria-hidden className="size-4 shrink-0" />}
                  </Link>
                );
              })}
            </li>
          ))}
        </ol>
      </nav>
      <details className="text-caption text-subtle-foreground border-border-subtle border-t pt-2">
        <summary className="w-fit cursor-pointer py-1">路线依据</summary>
        <p className="text-meta mt-1">{source}</p>
        <p className="text-meta mt-1 wrap-anywhere">{plan.summary}</p>
        {!!completedLessons && <p>已学完 {completedLessons} 节短课</p>}
      </details>
    </Card>
  );
}
