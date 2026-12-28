import { QuickPractice } from '@/components/interviews/quick-practice';
import { PageHeader } from '@/components/common/page-header';
import { comparisonPath } from '@/lib/answer-comparison';
import { ArrowLeft, ArrowRight, ChevronDown, Layers3, Route } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { EmptyState } from '@/components/common/page-state';
import { StartLesson } from '@/components/lessons/start-lesson';
import { ProjectDate } from '@/components/projects/document-meta';
import { AnswerQuote } from '@/components/skills/answer-quote';
import { RouteProgressRing } from '@/components/skills/route-progress';
import { SkillArea } from '@/components/skills/skill-area';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { projectIdSchema } from '@/lib/project-documents';
import { skillStatusSchema } from '@/lib/review-status';
import { skillMapPath, skillMapSections } from '@/lib/skill-map-view';
import { cn } from '@/lib/utils';
import { skillIdSchema } from '@/server/content/role-config';
import { requireOwner } from '@/server/next/auth';
import { projectSkillMap } from '@/server/services/skill-map';
import { Planning } from '../intake-route';
import { routeRefreshStatus } from '@/server/services/project-refresh';

const filters = z.object({ status: skillStatusSchema.optional(), skill: skillIdSchema.optional() });
type MapView = NonNullable<Awaited<ReturnType<typeof projectSkillMap>>>;

function RecordCard({
  projectId,
  topic,
  practiceAllowed,
}: {
  projectId: string;
  topic: NonNullable<MapView['selected']>;
  practiceAllowed: boolean;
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
      {!topic.active && topic.skillId.includes('.personal.') && (
        <p className="text-meta text-muted-foreground">这份资料当前未在本项目启用。</p>
      )}
      {topic.active && practiceAllowed && (
        <QuickPractice projectId={projectId} skillId={topic.skillId} label="练这一项" />
      )}
      {topic.timeline.length > 1 && (
        <section className="border-border-subtle grid gap-2 border-t pt-3">
          <h3 className="text-meta font-semibold">这项技能的变化</h3>
          <ol className="grid gap-3">
            {topic.timeline.map((row) => (
              <li key={row.id} className="border-border grid gap-1 border-l-2 pl-3">
                <span className="text-caption text-muted-foreground">
                  <ProjectDate date={row.at} /> · {row.name}
                </span>
                {row.quote && <AnswerQuote quote={row.quote} />}
                {row.summary && row.summary !== row.quote && (
                  <p className="text-meta wrap-anywhere">{row.summary}</p>
                )}
                {row.link && (
                  <Link
                    className="text-meta text-primary w-fit hover:underline"
                    href={row.link.href}
                  >
                    {row.link.label}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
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

const dutyStatusMeta = [
  { key: 'confirmed', label: '已有回答证据', dot: 'bg-status-demonstrated' },
  { key: 'needs_evidence', label: '答过待补', dot: 'bg-status-gap' },
  { key: 'unpracticed', label: '未练', dot: 'bg-track' },
  { key: 'missing', label: '缺可练题', dot: 'bg-status-unverified' },
] as const;

function FeaturedDutyProgress({
  duties,
}: {
  duties: readonly { title: string; status: (typeof dutyStatusMeta)[number]['key'] }[];
}) {
  const total = duties.length;
  const confirmed = duties.filter((d) => d.status === 'confirmed').length;
  const pct = total > 0 ? (confirmed / total) * 100 : 0;
  const counts = Object.fromEntries(
    dutyStatusMeta.map(({ key }) => [key, duties.filter((d) => d.status === key).length]),
  ) as Record<(typeof dutyStatusMeta)[number]['key'], number>;
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 sm:gap-x-6">
        <div
          role="img"
          aria-label={
            '路线共 ' +
            total +
            ' 项核心职责，' +
            dutyStatusMeta.map(({ key, label }) => label + ' ' + counts[key]).join('，')
          }
          className="relative grid size-28 shrink-0 place-items-center sm:size-36"
        >
          <svg viewBox="0 0 120 120" aria-hidden className="absolute inset-0 size-full -rotate-90">
            <circle cx="60" cy="60" r="52" className="stroke-track fill-none" strokeWidth="11" />
            {confirmed > 0 && (
              <circle
                cx="60"
                cy="60"
                r="52"
                pathLength="100"
                strokeWidth="11"
                className="stroke-status-demonstrated fill-none"
                strokeDasharray={`${Math.max(pct - 1.2, 0.4)} 100`}
              />
            )}
          </svg>
          <span className="grid justify-items-center text-center" aria-hidden>
            <span className="text-heading leading-none font-bold tabular-nums">
              {confirmed}
              <span className="text-meta text-muted-foreground font-semibold"> / {total}</span>
            </span>
            <span className="text-caption text-muted-foreground mt-1">已有回答证据</span>
          </span>
        </div>
        <ul className="grid min-w-0 gap-1.5" aria-label="核心职责状态">
          {dutyStatusMeta.map(({ key, label, dot }) => (
            <li key={key} className="text-caption sm:text-meta flex items-center gap-2">
              <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', dot)} />
              <span className="flex-1">{label}</span>
              <span className="font-semibold tabular-nums">{counts[key]}</span>
            </li>
          ))}
        </ul>
      </div>
      <details className="group min-w-0">
        <summary className="text-caption text-primary-soft-foreground flex w-fit cursor-pointer list-none items-center gap-1 font-medium hover:underline">
          查看 {total} 项核心职责明细
          <ChevronDown aria-hidden className="size-3.5 group-open:rotate-180" />
        </summary>
        <ul className="bg-card/80 rounded-item text-caption text-muted-foreground mt-2 grid gap-1.5 p-3">
          {duties.map(({ title, status }) => {
            const meta = dutyStatusMeta.find((item) => item.key === status);
            return (
              <li key={title} className="flex items-center justify-between gap-2">
                <span className="wrap-anywhere">{title}</span>
                <span className="shrink-0 font-medium">{meta?.label}</span>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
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
  const [view, refresh] = await Promise.all([
    projectSkillMap(ctx, id.data, skill),
    routeRefreshStatus(ctx, id.data),
  ]);
  if (!view) notFound();
  if (refresh) return <Planning id={id.data} goal="" job={refresh} updating />;
  const { selected } = view;
  const status = query.data.status && (selected?.status ?? query.data.status);
  const topics = view.areas.flatMap((a) => a.topics);
  const sections = skillMapSections(view.areas, view.route, { status, skill });
  const routeTopics = sections.route?.flatMap((s) => s.all) ?? [];
  const routeShown = sections.route?.filter((s) => s.shown.length) ?? [];
  const restShown = sections.rest.filter((s) => s.shown.length);
  const restCount = sections.rest.reduce((sum, s) => sum + s.all.length, 0);
  return (
    <>
      <PageHeader
        eyebrow={
          <Link
            href={'/projects/' + id.data}
            className="hover:text-foreground inline-flex min-h-6 w-fit items-center gap-1.5"
          >
            <ArrowLeft aria-hidden className="size-4" />
            {view.projectTitle}
          </Link>
        }
        title="技能地图"
        description={
          view.roleName + ' · ' + view.areas.length + ' 个领域 · ' + topics.length + ' 项技能'
        }
      />
      {sections.route && routeTopics.length > 0 && (
        <Card
          variant="raised"
          aria-labelledby="route-summary-title"
          className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-8"
        >
          <div className="grid min-w-0 content-start gap-2">
            <p className="text-meta text-primary-soft-foreground inline-flex items-center gap-1.5 font-semibold">
              <Route aria-hidden className="size-4" />
              本项目路线
            </p>
            <h2 id="route-summary-title" className="text-heading font-bold tabular-nums">
              {sections.route.length} 个方向 · {routeTopics.length} 项技能
            </h2>
            <p className="text-meta text-muted-foreground max-w-prose">
              {restCount
                ? '路线里的技能排在最前面。其余 ' + restCount + ' 项岗位技能可在下方查阅。'
                : '这个岗位的技能都在本项目路线里。'}
            </p>
          </div>
          <div className="w-full max-w-md min-w-0 lg:justify-self-end">
            {view.duties ? (
              <FeaturedDutyProgress duties={view.duties} />
            ) : (
              <RouteProgressRing
                completedLessons={view.completedLessons}
                statuses={routeTopics.map((t) => t.status)}
              />
            )}
          </div>
        </Card>
      )}
      <nav aria-label="按技能状态筛选" className="grid gap-2">
        <p className="text-caption text-subtle-foreground">
          按状态筛选岗位全部 {topics.length} 项技能
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {[undefined, ...skillStatusSchema.options].map((filter) => {
            const active = status === filter;
            const count = filter ? topics.filter((t) => t.status === filter).length : topics.length;
            return (
              <Link
                key={filter ?? 'all'}
                href={skillMapPath(id.data, filter)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'bg-card rounded-item shadow-card grid justify-items-start gap-2 border px-4 py-3',
                  active
                    ? 'border-primary ring-selection-ring ring-3'
                    : 'border-card-border hover:border-primary',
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
        </div>
      </nav>
      {!sections.route && (
        <p className="text-meta text-muted-foreground">
          完成短课会留下学习记录，学习效果需要通过新的面试回答复测确认。
        </p>
      )}
      {selected && (
        <RecordCard
          projectId={id.data}
          topic={selected}
          practiceAllowed={
            !view.route || view.route.some((area) => area.skillIds.includes(selected.skillId))
          }
        />
      )}
      {routeShown.length > 0 && (
        <section aria-labelledby="route-skills-title" className="grid min-w-0 gap-3">
          <h2 id="route-skills-title" className="text-title flex items-center gap-2 font-semibold">
            <Route aria-hidden className="text-primary-soft-foreground size-5" />
            路线中的技能
          </h2>
          <ol className="grid gap-3">
            {sections.route!.map(
              (section, i) =>
                section.shown.length > 0 && (
                  <li key={section.id} className="min-w-0">
                    <SkillArea
                      section={section}
                      index={i + 1}
                      projectId={id.data}
                      status={status}
                      selected={skill}
                    />
                  </li>
                ),
            )}
          </ol>
        </section>
      )}
      {restShown.length > 0 && (
        <section
          aria-labelledby={sections.route ? 'rest-skills-title' : undefined}
          aria-label={sections.route ? undefined : '岗位技能'}
          className="grid min-w-0 gap-3"
        >
          {sections.route && (
            <div className="grid gap-0.5">
              <h2
                id="rest-skills-title"
                className="text-title flex items-center gap-2 font-semibold"
              >
                <Layers3 aria-hidden className="text-muted-foreground size-5" />
                其余岗位技能
              </h2>
              <p className="text-caption text-subtle-foreground">
                {restCount} 项 · 不在本项目路线里，点开领域查看
              </p>
            </div>
          )}
          {restShown.map((section) => (
            <SkillArea
              key={section.id}
              section={section}
              projectId={id.data}
              status={status}
              selected={skill}
            />
          ))}
        </section>
      )}
      {!routeShown.length && !restShown.length && (
        <Card>
          <EmptyState
            title="该状态下暂无技能"
            description="可以切换状态，或查看这个岗位的全部技能。"
            action={
              <Button asChild size="sm" variant="secondary">
                <Link href={skillMapPath(id.data)}>查看全部技能</Link>
              </Button>
            }
          />
        </Card>
      )}
    </>
  );
}
