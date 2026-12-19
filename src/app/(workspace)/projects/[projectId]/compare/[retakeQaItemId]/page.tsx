import { AnswerComparison } from '@/components/review/answer-comparison';
import { StartLesson } from '@/components/lessons/start-lesson';
import { Button } from '@/components/ui/button';
import { lessonPath } from '@/lib/lesson';
import { positionPath } from '@/lib/lesson-progress';
import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOwner } from '@/server/next/auth';
import { projectLessons } from '@/server/services/classroom';
import { answerComparison } from '@/server/services/retakes';
const ids = z.object({ projectId: z.uuid(), retakeQaItemId: z.uuid() });
const query = z.object({ review: z.uuid().optional() });

export default async function ComparePage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/compare/[retakeQaItemId]'>) {
  const ctx = await requireOwner();
  const parsed = ids.safeParse(await params),
    search = query.safeParse(await searchParams);
  if (!parsed.success || !search.success) notFound();
  const { projectId, retakeQaItemId } = parsed.data;
  const view = await answerComparison(ctx, projectId, retakeQaItemId, search.data.review);
  if (!view) notFound();
  // Prefer the course from this feedback over other courses about the same skill.
  const study = [
    ...new Map(
      view.before.findings
        .filter((f) => f.action?.type === 'learn' && f.skillId && f.verdict !== 'withdraw')
        .map((f) => [f.skillId!, f] as const),
    ).values(),
  ];
  const courses = study.length ? await projectLessons(ctx, projectId) : [];
  const lessons = study.map((f) => {
    const course =
      courses.find(
        (c) =>
          c.source.kind === 'finding' &&
          c.source.reviewId === view.before.reportId &&
          c.skillId === f.skillId,
      ) ?? courses.find((c) => c.skillId === f.skillId);
    return course ? (
      <Button
        key={f.id}
        asChild
        size="sm"
        variant="soft"
        className="h-auto max-w-full py-1.5 wrap-anywhere"
      >
        <Link
          href={
            course.position
              ? positionPath(projectId, course.id, course.position)
              : lessonPath(projectId, course.id)
          }
        >
          <BookOpen aria-hidden />
          {course.completedAt ? '回看短课' : course.position ? '继续短课' : '开始短课'}
          {course.title ? ' · ' + course.title : ''}
        </Link>
      </Button>
    ) : (
      <StartLesson
        key={f.id}
        projectId={projectId}
        source={{ kind: 'finding', reviewId: view.before.reportId, findingId: f.id }}
        label={'开始短课' + (f.skill ? ' · ' + f.skill : '')}
      />
    );
  });
  return (
    <AnswerComparison
      projectId={projectId}
      view={view}
      lessons={lessons.length ? lessons : undefined}
    />
  );
}
