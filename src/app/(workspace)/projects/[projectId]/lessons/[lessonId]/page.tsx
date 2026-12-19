import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOwner } from '@/server/next/auth';
import { lessonWorkspace } from '@/server/services/lesson-workspace';
import { lessonRetakeTarget } from '@/server/services/classroom';
import { getLessonPracticePreference, getNarrationSettings } from '@/server/services/account';
import { narrationRates } from '@/lib/narration';
import { LessonContent, LessonGenerationStatus } from './workspace-view';
import { QueueNote } from '@/app/(workspace)/queue-note';
import { projectRoute } from '@/server/services/project-role';
import { routeRefreshStatus } from '@/server/services/project-refresh';
import { projectOverview } from '@/server/services/projects';

export default async function LessonPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/lessons/[lessonId]'>) {
  const ctx = await requireOwner();
  const ids = z.strictObject({ projectId: z.uuid(), lessonId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const { projectId, lessonId } = ids.data;
  const [view, practiceEnabled, narration] = await Promise.all([
    lessonWorkspace(ctx, projectId, lessonId),
    getLessonPracticePreference(ctx),
    getNarrationSettings(ctx),
  ]);
  if (!view) notFound();
  const [refresh, overview] =
    view.kind === 'ready'
      ? await Promise.all([routeRefreshStatus(ctx, projectId), projectOverview(ctx, projectId)])
      : [null, null];
  const route = overview && projectRoute(overview.project);
  const practiceAvailable =
    view.kind === 'ready' &&
    !refresh &&
    (!route || route.some((area) => area.skills.some((s) => s.skillId === view.course.skillId)));
  const query = await searchParams;
  const retake =
    view.kind === 'ready' &&
    view.course.source.kind === 'finding' &&
    (query.step === 'practice' || query.step === view.course.content.steps.at(-1)?.id)
      ? await lessonRetakeTarget(ctx, projectId, view.course.source)
      : null;
  return view.kind === 'job' ? (
    <LessonGenerationStatus
      projectId={projectId}
      view={view}
      waiting={<QueueNote jobId={lessonId} />}
    />
  ) : (
    <LessonContent
      projectId={projectId}
      lessonId={lessonId}
      practiceEnabled={practiceEnabled}
      practiceAvailable={practiceAvailable}
      narrationRate={narrationRates[narration.speed]}
      selected={query.step}
      practiceAnswer={query.answer}
      explain={query.explain === '1'}
      view={view}
      retake={retake ?? undefined}
    />
  );
}
