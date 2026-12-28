import { Activity, ChevronRight, Map as MapIcon, History, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { SkillStatusIcon } from '@/components/skills/skill-status-badge';
import {
  confirmedCount,
  CoreDutyRing,
  countStatuses,
  RouteProgressRing,
} from '@/components/skills/route-progress';
import { cn } from '@/lib/utils';
import type { SkillStatus } from '@/lib/review-status';
import { formatNames } from '@/lib/exercise-format';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import type { intakeStatus } from '@/server/services/project-intake';
import { PreparationWarmup } from '@/components/projects/preparation-warmup';
import type { PublicCard } from '@/server/domain/public-card';
import type { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { SubmitButton } from '@/components/common/submit-button';
import {
  PracticeGrowthControl,
  type PracticeGrowthStatus,
} from '@/components/projects/practice-growth-control';
import { RouteDetailsDialog } from '@/components/projects/route-details-dialog';
import { addPracticeQuestions } from './practice-growth-action';
import { CardFeedback } from './card-feedback';
import { prioritizePreparationSection } from './section-actions';
import { retryPreparationIntake } from '../intake-actions';

export function Planning({
  id,
  goal,
  job,
  updating = false,
  warmup,
}: {
  id: string;
  goal: string;
  job: Awaited<ReturnType<typeof intakeStatus>>;
  updating?: boolean;
  warmup?: PublicCard;
}) {
  const unsupportedRole = job?.lastError === 'internet_role_required';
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
      {warmup && !unsupportedRole && (
        <PreparationWarmup
          key={warmup.id + '/' + warmup.version}
          title={warmup.title}
          question={warmup.foundation}
          explanation={warmup.knowledge}
          criteria={warmup.criteria}
          source={{ url: warmup.sourceUrl, title: warmup.sourceTitle }}
          pending={!retry}
        />
      )}
      {retry ? (
        <JobProgress
          status="failed"
          step={unsupportedRole ? '请确认目标岗位' : '生成未完成'}
          errorCode={job?.lastError}
          reason={
            unsupportedRole
              ? '目前只支持互联网岗位，请写明目标岗位或换一份岗位说明。'
              : updating
                ? '新版资料已保存。请重试以开始新练习。'
                : '目标和资料已保存，可以从这里重试。'
          }
          action={
            unsupportedRole ? (
              <Button asChild>
                <Link href={updating ? '/projects/' + id + '/materials' : '/projects/new'}>
                  {updating ? '修改岗位描述' : '重新填写目标'}
                </Link>
              </Button>
            ) : (
              <form action={retryPreparationIntake.bind(null, id)}>
                <Button type="submit">{updating ? '重试更新' : '重新生成'}</Button>
              </form>
            )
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
          {!warmup && <RefreshWhilePending />}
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
type Sections = ReturnType<typeof snapshotSchema.parse>['sections'];

function TopicFormat({ topic }: { topic: Topic }) {
  return 'format' in topic && topic.format ? (
    <span className="text-caption text-subtle-foreground ml-1">{formatNames[topic.format]}</span>
  ) : null;
}

export function sectionsPending(sections: Sections) {
  return (
    !!sections &&
    (sections.items.some((item) => item.status === 'pending' || item.status === 'running') ||
      sections.audit === 'running' ||
      (sections.audit === 'pending' && sections.items.every((item) => item.status === 'ready')))
  );
}

export function TopicDetails({
  projectId,
  topic,
  note,
}: {
  projectId: string;
  topic: Topic;
  note?: string;
}) {
  const card = 'publicCard' in topic ? topic.publicCard : undefined;
  const knowledge = ('knowledge' in topic ? topic.knowledge : undefined) ?? card?.knowledge;
  return (
    <footer className="border-raised-border text-meta text-muted-foreground flex flex-wrap items-start justify-between gap-3 border-t pt-4">
      <details key={topic.skillId} className="group min-w-0">
        <summary className="hover:text-primary flex w-fit cursor-pointer list-none items-center gap-1">
          {knowledge ? '查看知识要点与评价依据' : '查看评价要点'}
          <span className="sr-only">（可能含参考答案）</span>
          <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        {knowledge && <p className="mt-2 wrap-anywhere">{knowledge}</p>}
        <ul className="mt-2 list-disc space-y-1 pl-5 wrap-anywhere">
          {topic.criteria.map((c, k) => (
            <li key={k}>{c}</li>
          ))}
        </ul>
        {card && (
          <>
            <p className="mt-2 wrap-anywhere">
              <span className="font-semibold">易错点　</span>
              {card.pitfall}
            </p>
            <a
              href={card.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary-soft-foreground mt-2 inline-block hover:underline"
            >
              {card.sourceTitle} · {card.sourceVersion}
            </a>
            <CardFeedback key={card.id + ':' + card.version} id={card.id} version={card.version} />
          </>
        )}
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
  duties,
  stopped,
  growth,
}: {
  projectId: string;
  snapshot: ReturnType<typeof snapshotSchema.parse>;
  areas: ReturnType<typeof projectCurriculum>['areas'];
  recommendedSkill?: string;
  states: Record<string, { status: SkillStatus; unavailable?: boolean }>;
  completedLessons?: number;
  duties?: React.ComponentProps<typeof CoreDutyRing>['duties'] | null;
  stopped?: boolean;
  growth?: PracticeGrowthStatus | null;
}) {
  const { plan, bank, matching, sections } = snapshot;
  const changes = sections?.changes;
  const visibleChanges =
    changes && (changes.added.length || changes.changed.length || changes.removed.length)
      ? changes
      : null;
  const available = areas
    .filter((a) => a.areaId !== 'personal')
    .reduce((total, a) => total + a.topics.length, 0);
  const prepared = sections?.items.filter((item) => item.status === 'ready').length;
  const sectionButton = (index: number, label: string) =>
    sections && (
      <form
        action={prioritizePreparationSection.bind(null, projectId, sections.generationId, index)}
      >
        <SubmitButton size="sm" variant="ghost" pendingLabel="正在提交…">
          {label}
        </SubmitButton>
      </form>
    );
  const source = bank
    ? matching
      ? '先按目标规划，再匹配' + bank.name + '资料'
      : '参考' + bank.name + '题库'
    : '由 AI 按目标独立规划';
  const status = (t: Topic) => states[t.skillId]?.status ?? 'unverified';
  const home = '/projects/' + projectId;
  const topicHref = (topic: Topic) => home + '?skill=' + encodeURIComponent(topic.skillId);
  const latestBatch = sections?.growth?.batch;
  const latestTopics =
    growth?.status === 'ready' && latestBatch
      ? areas.flatMap((area) =>
          area.topics.filter(
            (topic) => 'expansion' in topic && topic.expansion?.batch === latestBatch,
          ),
        )
      : [];
  const dialogBadge =
    latestTopics.length > 0
      ? '新增 ' + latestTopics.length + ' 题'
      : sections?.audit === 'failed'
        ? '需查漏'
        : sections?.uncertain.length
          ? sections.uncertain.length + ' 项待确认'
          : visibleChanges
            ? '有更新'
            : undefined;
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
        {!duties && (
          <RouteProgressRing summaryOnly statuses={areas.flatMap((a) => a.topics.map(status))} />
        )}
      </header>
      {duties && <CoreDutyRing duties={duties} summaryOnly />}
      {sections && (
        <p className="text-caption text-muted-foreground px-1" role="status">
          {available} 题可练 · {prepared} / {sections.items.length} 个板块已备齐
        </p>
      )}
      {stopped && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-caption text-muted-foreground">后台准备已暂停</span>
          {sectionButton(-2, '继续准备')}
        </div>
      )}
      <nav aria-labelledby="route-title">
        <ol className="divide-border-subtle divide-y">
          {areas.map((area, index) => {
            const item = sections?.items[index];
            const original = area.topics.filter(
              (topic) => !('expansion' in topic && topic.expansion),
            );
            const added = area.topics.filter((topic) => 'expansion' in topic && topic.expansion);
            const visibleTopics = [...original.slice(0, 5), ...added.slice(-1)];
            const selected = area.topics.find((topic) => topic.skillId === recommendedSkill);
            if (selected && !visibleTopics.includes(selected)) visibleTopics.push(selected);
            const moreTopics = area.topics.filter((topic) => !visibleTopics.includes(topic));
            const topicLink = (t: Topic) => {
              const current = t.skillId === recommendedSkill;
              return (
                <Link
                  key={t.skillId}
                  href={topicHref(t)}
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
                    <TopicFormat topic={t} />
                    {'expansion' in t && !!t.expansion && (
                      <span className="text-caption text-subtle-foreground ml-1">补充</span>
                    )}
                    {states[t.skillId]?.unavailable && (
                      <span className="text-caption">（未启用）</span>
                    )}
                  </span>
                  {current && <ChevronRight aria-hidden className="size-4 shrink-0" />}
                </Link>
              );
            };
            return (
              <li
                key={area.areaId}
                className="grid gap-1 py-2"
                id={area.areaId === 'personal' ? 'personal-topics' : undefined}
              >
                <div className="text-caption text-subtle-foreground flex items-center justify-between gap-2 px-1 pb-1">
                  <h3 className="font-semibold wrap-anywhere">{area.title}</h3>
                  {item && item.status !== 'ready' ? (
                    <span className="shrink-0">
                      {item.status === 'failed'
                        ? area.topics.length
                          ? '可练 · 补充失败'
                          : '准备失败'
                        : item.status === 'running'
                          ? area.topics.length
                            ? '可练 · 补充中'
                            : '准备中'
                          : item.requested
                            ? '已设为优先'
                            : area.topics.length
                              ? '可练 · 待补充'
                              : '待准备'}
                    </span>
                  ) : (
                    <span className="shrink-0 tabular-nums">
                      {item && '可练 · '}
                      {confirmedCount(countStatuses(area.topics.map(status)))} /{' '}
                      {area.topics.length}
                      <span className="sr-only"> 项已展现或已复测</span>
                    </span>
                  )}
                </div>
                {item?.status === 'failed' && sectionButton(index, '重试')}
                {item?.status === 'pending' && !item.requested && sectionButton(index, '优先准备')}
                {visibleTopics.map(topicLink)}
                {moreTopics.length > 0 && (
                  <details className="text-caption text-muted-foreground px-1">
                    <summary className="w-fit cursor-pointer px-1 py-1">
                      查看另外 {moreTopics.length} 题
                    </summary>
                    {moreTopics.map(topicLink)}
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="border-border-subtle border-t pt-2">
        <RouteDetailsDialog badge={dialogBadge}>
          {growth && sections?.audit === 'ready' && (
            <section className="grid gap-2">
              <h3 className="text-meta font-semibold">补充新题</h3>
              <PracticeGrowthControl
                key={sections.generationId}
                growth={growth}
                hasRecentTopics={latestTopics.length > 0}
                action={addPracticeQuestions.bind(null, projectId, sections.generationId)}
              />
            </section>
          )}
          {!!latestTopics.length && (
            <details key={latestBatch} open className="bg-muted rounded-item text-meta p-3">
              <summary className="text-primary-soft-foreground w-fit cursor-pointer font-medium">
                本次新增 {latestTopics.length} 题
              </summary>
              <ul className="mt-2 grid gap-1">
                {latestTopics.map((topic) => (
                  <li key={topic.skillId}>
                    <Link
                      href={topicHref(topic)}
                      className="rounded-item hover:bg-card block min-h-9 px-2 py-1.5 font-medium wrap-anywhere"
                    >
                      {topic.title}
                      <TopicFormat topic={topic} />
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {visibleChanges && (
            <section className="bg-muted rounded-item grid gap-1.5 p-3">
              <h3 className="text-meta font-semibold">
                本次更新 · 新增 {visibleChanges.added.length} · 调整 {visibleChanges.changed.length}{' '}
                · 移除 {visibleChanges.removed.length}
              </h3>
              <ul className="text-caption text-muted-foreground grid gap-1">
                {!!visibleChanges.added.length && <li>新增 · {visibleChanges.added.join('、')}</li>}
                {!!visibleChanges.changed.length && (
                  <li>调整 · {visibleChanges.changed.join('、')}</li>
                )}
                {!!visibleChanges.removed.length && (
                  <li>移除 · {visibleChanges.removed.join('、')}</li>
                )}
              </ul>
            </section>
          )}
          {sections && sections.items.length > 0 && (
            <section className="grid gap-2">
              <h3 className="text-meta font-semibold">板块职责</h3>
              <ul className="grid gap-2">
                {sections.items.map((item, idx) => (
                  <li key={item.title + idx} className="bg-muted rounded-item grid gap-1 p-3">
                    <p className="text-meta font-medium">{item.title}</p>
                    <ul className="text-caption text-muted-foreground list-disc space-y-0.5 pl-4">
                      {item.duties.map((duty) => (
                        <li key={duty}>{duty}</li>
                      ))}
                    </ul>
                    {item.jdQuote && (
                      <blockquote className="text-caption text-subtle-foreground mt-1">
                        岗位描述 · {item.jdQuote}
                      </blockquote>
                    )}
                    {item.resumeQuote && (
                      <blockquote className="text-caption text-subtle-foreground mt-1">
                        简历 · {item.resumeQuote}
                      </blockquote>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {sections?.audit === 'running' && (
            <p className="text-caption text-muted-foreground">正在查漏</p>
          )}
          {sections?.audit === 'failed' && (
            <div className="bg-muted rounded-item flex items-center justify-between gap-2 p-3">
              <p className="text-meta text-muted-foreground">查漏未完成</p>
              {sectionButton(-1, '重试查漏')}
            </div>
          )}
          {!!sections?.uncertain.length && (
            <section className="bg-muted rounded-item grid gap-1.5 p-3">
              <h3 className="text-meta font-semibold">待确认 · {sections.uncertain.length} 项</h3>
              <ul className="text-caption text-muted-foreground list-disc space-y-1 pl-4">
                {sections.uncertain.map((value) => (
                  <li key={value}>{value}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="border-border-subtle grid gap-1 border-t pt-3">
            <h3 className="text-meta font-semibold">路线依据</h3>
            <p className="text-meta text-muted-foreground">{source}</p>
            <p className="text-meta text-muted-foreground wrap-anywhere">{plan.summary}</p>
            {!!completedLessons && (
              <p className="text-caption text-subtle-foreground">
                已学完 {completedLessons} 节短课
              </p>
            )}
          </section>
        </RouteDetailsDialog>
      </div>
    </Card>
  );
}
