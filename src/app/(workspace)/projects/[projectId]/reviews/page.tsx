import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/common/page-header';
import { projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { pendingActionsByReview } from '@/server/services/action-plans';
import { projectComparisons } from '@/server/services/retakes';
import { listInterviews } from '@/server/services/interviews';
import { projectOverview } from '@/server/services/projects';
import { ReviewLibrary } from './review-library';

export default async function ProjectReviewsPage({
  params,
}: PageProps<'/projects/[projectId]/reviews'>) {
  const ctx = await requireOwner();
  const parsed = projectIdSchema.safeParse((await params).projectId);
  if (!parsed.success) notFound();
  const projectId = parsed.data;
  const [project, sessions] = await Promise.all([
    projectOverview(ctx, projectId),
    listInterviews(ctx, projectId),
  ]);
  if (!project) notFound();
  const reviewIds = new Set(sessions.flatMap(({ reviewId }) => (reviewId ? [reviewId] : [])));
  const pendingReviews = reviewIds.size
    ? (await pendingActionsByReview(ctx)).filter(
        (review) => review.projectId === projectId && reviewIds.has(review.reviewId),
      )
    : [];
  const comparisons =
    !pendingReviews.length &&
    sessions.some((session) => session.source === 'retake' && session.reviewId)
      ? await projectComparisons(ctx, projectId)
      : [];

  return (
    <div className="grid gap-5">
      <PageHeader title="复盘与补强" />
      <ReviewLibrary
        projectId={projectId}
        sessions={sessions}
        pendingReviews={pendingReviews}
        comparisons={comparisons}
      />
    </div>
  );
}
