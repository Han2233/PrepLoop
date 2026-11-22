import { notFound } from 'next/navigation';
import { z } from 'zod';
import { LessonOverview } from '@/components/lessons/lesson-overview';
import { requireOwner } from '@/server/next/auth';
import { readLesson } from '@/server/services/lessons';

export default async function OverviewPage({
  params,
}: PageProps<'/projects/[projectId]/lessons/[lessonId]/overview'>) {
  const ctx = await requireOwner();
  const ids = z.strictObject({ projectId: z.uuid(), lessonId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const { projectId, lessonId } = ids.data;
  const course = await readLesson(ctx, projectId, lessonId);
  if (!course) notFound();
  return <LessonOverview lesson={course.content} projectId={projectId} lessonId={lessonId} />;
}
