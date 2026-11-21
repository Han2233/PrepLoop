import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOwner } from '@/server/next/auth';
import { lessonWorkspace } from '@/server/services/lesson-workspace';
import { LessonContent, LessonGenerationStatus } from './workspace-view';

export default async function LessonPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/lessons/[lessonId]'>) {
  const ctx = await requireOwner();
  const ids = z.strictObject({ projectId: z.uuid(), lessonId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const { projectId, lessonId } = ids.data;
  const view = await lessonWorkspace(ctx, projectId, lessonId);
  if (!view) notFound();
  return view.kind === 'job' ? (
    <LessonGenerationStatus projectId={projectId} view={view} />
  ) : (
    <LessonContent
      projectId={projectId}
      lessonId={lessonId}
      selected={(await searchParams).step}
      view={view}
    />
  );
}
