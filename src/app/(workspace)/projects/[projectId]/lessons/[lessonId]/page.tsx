import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOwner } from '@/server/next/auth';
import { lessonWorkspace } from '@/server/services/lesson-workspace';
import { getLessonPracticePreference, getNarrationSettings } from '@/server/services/account';
import { narrationRates } from '@/lib/narration';
import { LessonContent, LessonGenerationStatus } from './workspace-view';
import { QueueNote } from '@/app/(workspace)/queue-note';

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
  const query = await searchParams;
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
      narrationRate={narrationRates[narration.speed]}
      selected={query.step}
      practiceAnswer={query.answer}
      explain={query.explain === '1'}
      view={view}
    />
  );
}
