import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import { reviewPromptRefs } from '../agents/reviewer';
import { retryFailedJob } from '../db/repositories/jobs';
import { AppError } from '../errors';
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

export async function reviewJob(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const [job] = await ctx.db
    .select({ id: jobs.id, status: jobs.status, lastError: jobs.lastError })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, reviewJobType),
        sql`${jobs.payload}->>'projectId' = ${projectId} and ${jobs.payload}->>'interviewId' = ${interviewId}`,
        revisionId ? sql`${jobs.payload}->>'revisionId' = ${revisionId}` : undefined,
      ),
    )
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return job;
}
export async function retryReview(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const job = await reviewJob(ctx, projectId, interviewId, revisionId);
  if (!job) throw new AppError('not_found');
  await retryFailedJob(ctx, reviewJobType, job.id);
}
