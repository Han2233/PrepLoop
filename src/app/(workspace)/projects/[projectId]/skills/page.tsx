import { comparisonPath } from '@/lib/answer-comparison';
import { ArrowLeft, ArrowRight, ChevronRight, Layers3 } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { EmptyState } from '@/components/common/page-state';
import { StartLesson } from '@/components/lessons/start-lesson';
import { ProjectDate } from '@/components/projects/document-meta';
import { AnswerQuote } from '@/components/skills/answer-quote';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { projectIdSchema } from '@/lib/project-documents';
import { skillStatusSchema, type SkillStatus } from '@/lib/review-status';
import { cn } from '@/lib/utils';
import { skillIdSchema } from '@/server/content/role-config';
import { requireOwner } from '@/server/next/auth';
import { projectSkillMap } from '@/server/services/skill-map';

const filters = z.object({ status: skillStatusSchema.optional(), skill: skillIdSchema.optional() });
type MapView = NonNullable<Awaited<ReturnType<typeof projectSkillMap>>>;
function mapUrl(projectId: string, status?: SkillStatus, skill?: string) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (skill) params.set('skill', skill);
  return (
    '/projects/' +
    projectId +
    '/skills' +
    (params.size ? '?' + params : '') +
    (skill ? '#skill-record' : '')
  );
}

function RecordCard({
  projectId,
  topic,
}: {
  projectId: string;
  topic: NonNullable<MapView['selected']>;
}) {
  return (
    <Card id="skill-record" aria-label="当前状态依据" className="grid scroll-mt-4 gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <p className="text-caption text-muted-foreground">当前状态依据</p>
          <h2 className="text-heading font-semibold">{topic.title}</h2>
        </div>
        <SkillStatusBadge status={topic.status} />
      </div>
      <div className="grid max-w-[720px] min-w-0 gap-2">
        <p className="text-meta text-muted-foreground">
          {topic.source}
          {topic.date && (
            <>
              {' '}
              · <ProjectDate date={topic.date} />
            </>
          )}
        </p>
        {topic.summary && topic.summary !== topic.quote && (
          <p className="text-body wrap-anywhere whitespace-pre-line">{topic.summary}</p>
        )}
        {topic.quote && <AnswerQuote quote={topic.quote} />}
        {topic.status === 'unverified' && (
          <p className="text-meta text-muted-foreground">
            本项目尚无支持这项技能的已核验面试回答。
          </p>
        )}
        {topic.link && (
          <Button asChild variant="soft" size="sm" className="w-fit">
            <Link href={topic.link.href}>
              {topic.link.label}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        )}
      </div>
      {topic.comparisons?.length > 0 && (
        <div className="border-border-subtle grid gap-2 border-t pt-3">
          <h3 className="text-meta font-medium">同题复测记录</h3>
          {topic.comparisons.map((c) => (
            <Link
              key={c.reviewId}
              className="text-meta text-primary w-fit underline-offset-4 hover:underline"
              href={comparisonPath(projectId, c.qaItemId, c.reviewId)}
            >
              查看回答对比 · {c.completedAt && <ProjectDate date={c.completedAt} />}
            </Link>
          ))}
        </div>
      )}
      {topic.status === 'unverified' && topic.criteria.length > 0 && (
        <div className="border-border-subtle grid gap-2 border-t pt-3">
          <h3 className="text-meta font-medium">岗位评价要点</h3>
          <ul className="text-body text-muted-foreground grid list-disc gap-1 ps-5">
            {topic.criteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {topic.active && (
            <StartLesson projectId={projectId} source={{ kind: 'skill', skillId: topic.skillId }} />
          )}
        </div>
      )}
    </Card>
  );
}

export default async function SkillMapPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/skills'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  const query = filters.safeParse(await searchParams);
  if (!id.success || !query.success) notFound();
  const { skill } = query.data;
  const view = await projectSkillMap(ctx, id.data, skill);
  if (!view) notFound();
  const status = query.data.status && (view.selected?.status ?? query.data.status);
  const topics = view.areas.flatMap((a) => a.topics);
  const visible = view.areas
    .map((a) => ({ ...a, topics: a.topics.filter((t) => !status || t.status === status) }))
    .filter((a) => a.topics.length);
  return (
    <>
      <header className="grid gap-2">
        <Link
          href={'/projects/' + id.data}
          className="text-meta text-muted-foreground hover:text-foreground flex min-h-6 w-fit items-center gap-1.5"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {view.projectTitle}
        </Link>
        <h1 className="text-heading font-semibold">技能地图</h1>
        <p className="text-meta text-muted-foreground">
          {view.roleName} · {view.areas.length} 个领域 · {topics.length} 项技能
        </p>
      </header>
      <nav
        aria-label="按技能状态筛选"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {[undefined, ...skillStatusSchema.options].map((filter) => {
          const active = status === filter;
          const count = filter ? topics.filter((t) => t.status === filter).length : topics.length;
          return (
            <Link
              key={filter ?? 'all'}
              href={mapUrl(id.data, filter)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'bg-card rounded-item grid justify-items-start gap-2 border px-4 py-3',
                active
                  ? 'border-primary ring-selection-ring ring-2'
                  : 'border-border hover:border-primary',
              )}
            >
              {filter ? (
                <SkillStatusBadge status={filter} />
              ) : (
                <span className="text-meta flex items-center gap-2 font-medium">
                  <Layers3 aria-hidden className="size-4" />
                  全部技能
                </span>
              )}
              <span className="text-heading font-semibold tabular-nums">{count}</span>
            </Link>
          );
        })}
      </nav>
      <p className="text-meta text-muted-foreground">
        完成短课会留下学习记录，学习效果需要通过新的面试回答复测确认。
      </p>
      {view.selected && <RecordCard projectId={id.data} topic={view.selected} />}
      {visible.map((area) => (
        <Card key={area.id} className="grid min-w-0 gap-3">
          <div className="flex items-baseline gap-2">
            <h2 className="text-title font-semibold">{area.title}</h2>
            <span className="text-caption text-muted-foreground">{area.topics.length} 项</span>
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-2">
            {area.topics.map((t) => (
              <li key={t.id}>
                <Link
                  href={mapUrl(id.data, status, t.id)}
                  prefetch={false}
                  aria-current={t.id === skill ? 'true' : undefined}
                  className={cn(
                    'rounded-item hover:border-primary grid h-full gap-3 border p-3',
                    t.id === skill
                      ? 'border-primary bg-primary-soft'
                      : 'border-border bg-background',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-body font-semibold wrap-anywhere">{t.title}</h3>
                    <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SkillStatusBadge status={t.status} />
                    <span className="text-caption text-muted-foreground">{t.source}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {!visible.length && (
        <Card>
          <EmptyState
            title="该状态下暂无技能"
            description="可以切换状态，或查看这个岗位的全部技能。"
            action={
              <Button asChild size="sm" variant="secondary">
                <Link href={mapUrl(id.data)}>查看全部技能</Link>
              </Button>
            }
          />
        </Card>
      )}
    </>
  );
}
