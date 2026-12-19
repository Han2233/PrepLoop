import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/common/page-header';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { Button } from '@/components/ui/button';
import { projectIdSchema } from '@/lib/project-documents';
import { cn } from '@/lib/utils';
import { sessionProgress } from '@/lib/session-progress';
import { requireOwner } from '@/server/next/auth';
import { projectLessons } from '@/server/services/classroom';
import { listInterviews } from '@/server/services/interviews';
import { projectOverview } from '@/server/services/projects';
import { projectComparisons } from '@/server/services/retakes';
import { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { skillStates } from '@/server/services/skill-map';
import { historyFilters, RecentSessions } from '../recent-sessions';
import { Growth } from '../growth';

const filterKeys = Object.keys(historyFilters) as (keyof typeof historyFilters)[];

export default async function ProjectHistoryPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/history'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const projectId = id.data;
  const [overview, sessions, courses, query] = await Promise.all([
    projectOverview(ctx, projectId),
    listInterviews(ctx, projectId),
    projectLessons(ctx, projectId),
    searchParams,
  ]);
  if (!overview) notFound();
  const filter = filterKeys.find((key) => key === query.kind) ?? 'all';
  const { project } = overview;
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const topics = snapshot
    ? projectCurriculum(
        snapshot.plan,
        snapshot.bank,
        projectId,
        project.materialTopics,
      ).areas.flatMap((area) => area.topics)
    : [];
  const [states, pairs] = await Promise.all([
    skillStates(
      ctx,
      projectId,
      topics.map((topic) => topic.skillId),
    ),
    filter === 'all' || filter === 'interviews' ? projectComparisons(ctx, projectId) : [],
  ]);
  const milestones = topics
    .flatMap((topic) => {
      const state = states.get(topic.skillId);
      if (
        !state?.source ||
        (state.status === 'unverified' && state.source.kind !== 'lesson_completed')
      )
        return [];
      return [
        { skillId: topic.skillId, title: topic.title, status: state.status, at: state.source.at },
      ];
    })
    .sort((a, b) => +b.at - +a.at)
    .slice(0, 3);

  const completed = courses.filter((course) => course.completedAt).length;
  const reviewed = sessions.filter((session) => session.reviewId).length;
  const href = '/projects/' + projectId + '/history';
  return (
    <div className="@container grid gap-5">
      {sessions.some((session) => sessionProgress(session).pending) && <RefreshWhilePending />}
      <PageHeader title="练习记录" />
      <nav aria-label="记录类型" className="flex flex-wrap gap-2">
        {filterKeys.map((key) => (
          <Button key={key} asChild variant={key === filter ? 'soft' : 'ghost'} size="sm">
            <Link
              href={key === 'all' ? href : href + '?kind=' + key}
              aria-current={key === filter ? 'page' : undefined}
            >
              {historyFilters[key]}
            </Link>
          </Button>
        ))}
      </nav>
      <div
        className={cn(
          'grid items-start gap-5',
          !!(completed || reviewed || milestones.length) &&
            '@[580px]:grid-cols-[minmax(0,3fr)_minmax(12rem,2fr)]',
        )}
      >
        <RecentSessions
          projectId={projectId}
          sessions={sessions}
          courses={courses}
          history={filter}
          comparisons={new Map(pairs.map((pair) => [pair.reviewId, pair]))}
        />
        <Growth
          projectId={projectId}
          milestones={milestones}
          completed={completed}
          reviewed={reviewed}
        />
      </div>
    </div>
  );
}
