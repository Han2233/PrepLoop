import { QuickPractice } from '@/components/interviews/quick-practice';
import type { MaterialHint } from '@/lib/personal-materials';
import { Activity, Waypoints, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { StartLesson } from '@/components/lessons/start-lesson';
import { ContinueLesson, type LessonResume } from '@/components/lessons/continue-lesson';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { confirmedCount, countStatuses, SkillSegmentBar } from '@/components/skills/route-progress';
import type { SkillStatus } from '@/lib/review-status';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import type { intakeStatus } from '@/server/services/project-intake';
import { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { retryPreparationIntake } from '../intake-actions';

export function Planning({
  id,
  goal,
  job,
}: {
  id: string;
  goal: string;
  job: Awaited<ReturnType<typeof intakeStatus>>;
}) {
  const retry = !job || job.status === 'failed' || job.status === 'cancelled';
  return (
    <Card id="preparation" className="mx-auto grid w-full max-w-2xl gap-5 py-8">
      <Activity aria-hidden className="text-primary size-7" />
      <h1 className="text-heading font-semibold">正在准备你的练习路线</h1>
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
          reason="目标和资料已保存，可以从这里重试。"
          action={
            <form action={retryPreparationIntake.bind(null, id)}>
              <Button type="submit">重新生成</Button>
            </form>
          }
        />
      ) : (
        <>
          <JobProgress
            status={job.status === 'queued' ? 'queued' : 'running'}
            step={
              job.status === 'queued' ? '等待规划任务开始' : '正在梳理岗位方向、练习顺序和评价要点'
            }
            waiting={<QueueNote jobId={job.id} />}
          />
          <RefreshWhilePending />
        </>
      )}
    </Card>
  );
}

export function GeneratedRoute({
  projectId,
  snapshot,
  personalTopics = [],
  resume = {},
  recommendedSkill,
  states,
}: {
  projectId: string;
  snapshot: unknown;
  personalTopics?: MaterialHint[];
  /** Per skill, the lesson the learner last read and where they are in it (O1-26). */
  resume?: Record<string, LessonResume>;
  /** Per skill, its verified status and the record behind it (O1-22). */
  recommendedSkill?: string;
  states?: Record<string, { status: SkillStatus; note: string; unavailable?: boolean }>;
}) {
  const { plan, bank, matching } = snapshotSchema.parse(snapshot);
  const source = bank
    ? matching
      ? '先按目标规划，再匹配' + bank.name + '资料'
      : '参考' + bank.name + '题库'
    : '由 AI 按目标独立规划';
  const { areas } = projectCurriculum(plan, bank, projectId, personalTopics);
  return (
    <Card
      id="preparation"
      aria-labelledby="route-title"
      className="grid min-w-0 scroll-mt-4 gap-2 p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="route-title" className="text-title flex items-center gap-2 font-semibold">
          <Waypoints aria-hidden className="text-primary size-5" />
          你的准备路线
        </h2>
        <span className="text-caption text-subtle-foreground">
          {areas.length} 个方向 · {areas.reduce((n, a) => n + a.topics.length, 0)} 个考点
        </span>
      </header>
      <ol className="divide-border-subtle divide-y">
        {areas.map((a, i) => {
          const skills = a.topics.map((t) => ({
            title: t.title,
            status: states?.[t.skillId]?.status ?? ('unverified' as const),
          }));
          const count = confirmedCount(countStatuses(skills.map((t) => t.status)));
          const current = a.topics.some((t) => t.skillId === recommendedSkill);
          return (
            <li key={a.areaId} id={a.areaId === 'personal' ? 'personal-topics' : undefined}>
              <details className="group/area">
                <summary className="hover:bg-muted rounded-item flex cursor-pointer list-none items-center gap-2.5 py-3 sm:gap-4 sm:px-1">
                  <span
                    aria-hidden
                    className="bg-primary-soft text-primary-soft-foreground text-meta grid size-8 shrink-0 place-items-center rounded-full font-semibold"
                  >
                    {i + 1}
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-body font-semibold wrap-anywhere">{a.title}</span>
                    <span className="text-caption text-subtle-foreground tabular-nums">
                      {current && (
                        <span className="text-primary-soft-foreground font-medium">
                          今天建议 ·{' '}
                        </span>
                      )}
                      {count} / {skills.length} 项<span className="sr-only">已展现或已复测</span>
                    </span>
                  </span>
                  <SkillSegmentBar skills={skills} className="w-14 sm:w-24" />
                  <ChevronDown
                    aria-hidden
                    className="text-muted-foreground size-4 shrink-0 group-open/area:rotate-180"
                  />
                </summary>
                <div className="grid gap-1 pb-2 sm:pl-12">
                  {a.topics.map((t) => (
                    <details
                      key={t.skillId}
                      open={t.skillId === recommendedSkill}
                      className="group border-border-subtle border-t py-1"
                    >
                      <summary className="text-meta hover:text-primary-soft-foreground flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-medium">
                        <span className="min-w-0 flex-1 wrap-anywhere">{t.title}</span>
                        {states && (
                          <SkillStatusBadge status={states[t.skillId]?.status ?? 'unverified'} />
                        )}
                        <ChevronDown
                          aria-hidden
                          className="text-muted-foreground size-4 shrink-0 group-open:rotate-180"
                        />
                      </summary>
                      <div className="grid gap-2 py-2">
                        <p className="text-body text-muted-foreground wrap-anywhere">
                          {t.exercise}
                        </p>
                        {states?.[t.skillId]?.note && (
                          <span className="text-caption text-subtle-foreground">
                            {states[t.skillId]!.note}
                          </span>
                        )}
                        <details className="text-meta text-muted-foreground">
                          <summary className="w-fit cursor-pointer">
                            查看评价要点（可能含参考答案）
                          </summary>
                          <ul className="mt-2 list-disc space-y-1 pl-5">
                            {t.criteria.map((c, k) => (
                              <li key={k}>{c}</li>
                            ))}
                          </ul>
                        </details>
                        <div className="flex flex-wrap items-center gap-3">
                          {resume[t.skillId] ? (
                            <ContinueLesson resume={resume[t.skillId]!} />
                          ) : (
                            !states?.[t.skillId]?.unavailable && (
                              <StartLesson
                                projectId={projectId}
                                source={{ kind: 'skill', skillId: t.skillId }}
                              />
                            )
                          )}
                          {states?.[t.skillId]?.unavailable ? (
                            <p className="text-meta text-muted-foreground">
                              这份资料当前未在本项目启用。
                            </p>
                          ) : (
                            <QuickPractice
                              projectId={projectId}
                              skillId={t.skillId}
                              label="练这一项"
                            />
                          )}
                          <Link
                            className="text-meta text-primary hover:underline"
                            href={
                              '/projects/' +
                              projectId +
                              '/skills?skill=' +
                              t.skillId +
                              '#skill-record'
                            }
                          >
                            查看技能记录
                          </Link>
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      <details className="text-caption text-subtle-foreground">
        <summary className="w-fit cursor-pointer py-1">路线依据</summary>
        <p className="text-meta mt-1">{source}</p>
        <p className="text-meta mt-1 wrap-anywhere">{plan.summary}</p>
      </details>
    </Card>
  );
}
