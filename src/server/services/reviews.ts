import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import { reviewPromptRefs } from '../agents/reviewer';
import { jobs } from '../db/schema';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export { listPendingReviewActions, readCompletedReview } from '../db/repositories/reviews';

export const reviewJobType = 'review.generate';
export const reviewPayload = interviewIds.extend({
  revisionId: z.uuid(),
  // Older interview archives queued only the three source IDs.
  basis: z.string().optional(),
});

export function reviewKey(revisionId: string, rubricVersion: string) {
  return [
    'review',
    revisionId,
    rubricVersion,
    reviewPromptRefs.generate,
    reviewPromptRefs.verify,
  ].join(':');
}

export async function queueReview(
  ctx: ServiceContext,
  source: z.infer<typeof interviewIds> & { revisionId: string },
  rubricVersion: string,
) {
  const basis = reviewKey(source.revisionId, rubricVersion);
  // Adopt an earlier-format job unless it has already pinned different review instructions.
  const [legacy] = await ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, reviewJobType),
        eq(jobs.idempotencyKey, ctx.ownerId + '/' + source.revisionId),
        sql`${jobs.payload}->>'projectId' = ${source.projectId} and ${jobs.payload}->>'interviewId' = ${source.interviewId}`,
        sql`coalesce(${jobs.state}->>'basis', ${basis}) = ${basis}`,
      ),
    );
  if (legacy) return legacy.id;
  return enqueueJob(ctx, {
    type: reviewJobType,
    idempotencyKey: basis,
    payload: { ...source, basis },
  });
}
