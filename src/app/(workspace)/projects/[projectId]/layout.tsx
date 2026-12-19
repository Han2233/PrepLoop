import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { comparisonPath } from '@/lib/answer-comparison';
import { reportComparisons } from '@/server/services/retakes';
import { PracticePath } from '@/components/projects/practice-path';
import { interviewPath } from '@/lib/interviews';
import { reviewPath } from '@/lib/review-detail';
import { projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { remediationLessonIds } from '@/server/services/lessons';
import { recentPractice } from '@/server/services/project-next-step';
import { listInterviews } from '@/server/services/interviews';

export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const [sessions, remediation] = await Promise.all([
    listInterviews(ctx, id.data),
    remediationLessonIds(ctx, id.data),
  ]);
  const last = sessions.find(
    (s) => s.source === 'mock' && s.status !== 'completed' && s.status !== 'abandoned',
  );
  const report = recentPractice(sessions).find(
    (s) => s.source !== 'retake' && s.reviewId,
  )?.reviewId;
  const target = report ? reviewPath(id.data, report) : null;
  const retakes = sessions.filter((s) => s.source === 'retake');
  const active = retakes.find((s) => s.status !== 'completed' && s.status !== 'abandoned');
  const completed = retakes.find((s) => s.reviewId)?.reviewId;
  const [pair] = completed ? await reportComparisons(ctx, id.data, completed) : [];
  const followUp = pair
    ? comparisonPath(id.data, pair.qaItemId, pair.reviewId)
    : target
      ? target + '#practice-again'
      : null;
  return (
    <>
      <PracticePath
        home={'/projects/' + id.data}
        interview={last ? interviewPath(id.data, last.id) : null}
        review={target}
        retake={active ? interviewPath(id.data, active.id) : followUp}
        remediationLessons={remediation.map((x) => x.id)}
        retakeIds={retakes.map((s) => s.id)}
      />
      {children}
    </>
  );
}
