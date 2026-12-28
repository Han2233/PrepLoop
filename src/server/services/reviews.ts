import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import {
  aggregateReviewCoachSummary,
  questionCoachInsightSchema,
  type QuestionCoachInsight,
  type ReviewCoachSummary,
} from '../../lib/review-coach';
import type { InterviewState } from '../domain/interview-state';
import { productReviewPromptRefs, scopedReviewPromptRefs } from '../agents/reviewer';
import { previewPriority } from '../domain/review-schedule';
import { retryFailedJob } from '../db/repositories/jobs';
import { AppError } from '../errors';
import { findings, jobs, qaItems, reviewItems, reviews, utterances } from '../db/schema';
import { readReviewArchive } from '../db/repositories/reviews';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export { listPendingReviewActions, readCompletedReview } from '../db/repositories/reviews';
export { reviewDetail, reviewDetail as getReviewDetail } from './review-detail';

/**
 * Extracts and aggregates v2 hiring coach insights from persisted review_items.calls metadata.
 * Returns null gracefully for legacy v1.0.0 reviews that predate coachInsight.
 */
export function extractReviewCoachSummary(
  items: readonly { calls: readonly unknown[] }[],
  verifiedFindings: readonly {
    stage: string;
    verdict: string | null;
    finding: { issueType: string | null; claim: string } | null;
  }[] = [],
): ReviewCoachSummary | null {
  const insights: QuestionCoachInsight[] = [];
  for (const item of items) {
    for (const call of item.calls) {
      if (!call || typeof call !== 'object' || !('coachInsight' in call)) continue;
      const parsed = questionCoachInsightSchema.safeParse(call.coachInsight);
      if (parsed.success) insights.push(parsed.data);
    }
  }
  const demonstratedClaims = verifiedFindings.flatMap((row) =>
    row.stage === 'verified' &&
    (row.verdict === 'keep' || row.verdict === 'revise') &&
    row.finding &&
    row.finding.issueType === null &&
    row.finding.claim
      ? [row.finding.claim]
      : [],
  );
  return aggregateReviewCoachSummary(insights, demonstratedClaims);
}

export const reviewJobType = 'review.generate';
export const reviewPayload = interviewIds.extend({
  revisionId: z.uuid(),
  // Older interview archives queued only the three source IDs.
  basis: z.string().optional(),
});

export function matchingPromptRefs(state?: InterviewState) {
  return state &&
    !state.retake &&
    state.session?.round !== 'hr' &&
    state.turns.some(
      (turn) =>
        !turn.openQuestion &&
        turn.reviewScope?.length === 0 &&
        !turn.targetCriterionIds.length &&
        state.plan[turn.mainIndex]?.practice?.routeExercise,
    )
    ? scopedReviewPromptRefs
    : {};
}

export function reviewKey(revisionId: string, rubricVersion: string, state?: InterviewState) {
  // The queue key is bounded. The report still stores each full PromptRef.
  const basis = [
    rubricVersion,
    ...Object.values(productReviewPromptRefs),
    ...Object.values(matchingPromptRefs(state)),
  ];
  return (
    'review:' + revisionId + ':' + createHash('sha256').update(JSON.stringify(basis)).digest('hex')
  );
}

export async function queueReview(
  ctx: ServiceContext,
  source: z.infer<typeof interviewIds> & { revisionId: string },
  rubricVersion: string,
  state?: InterviewState,
) {
  const basis = reviewKey(source.revisionId, rubricVersion, state);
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

async function currentReviewJob(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const [job] = await ctx.db
    .select({
      id: jobs.id,
      status: jobs.status,
      lastError: jobs.lastError,
      // Polling and preview never load private draft checkpoints.
      reviewId: sql<string | null>`${jobs.state}->>'reviewId'`,
      payload: jobs.payload,
    })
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
export async function reviewJob(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const job = await currentReviewJob(ctx, projectId, interviewId, revisionId);
  if (!job) return undefined;
  const { id, status, lastError } = job;
  return { id, status, lastError };
}

/** Read only immutable checked items from the current generating review. */
export async function readReviewPreview(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
) {
  const { db, ownerId } = ctx;
  const job = await currentReviewJob(ctx, projectId, interviewId);
  if (!job || job.status === 'succeeded' || job.status === 'cancelled') return null;
  const reviewId = z.uuid().safeParse(job.reviewId);
  if (!reviewId.success) return null;
  const source = reviewPayload.safeParse(job.payload);
  if (!source.success) return null;
  const [report] = await db
    .select({ id: reviews.id })
    .from(reviews)
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.id, reviewId.data),
        eq(reviews.projectId, projectId),
        eq(reviews.interviewId, interviewId),
        eq(reviews.revisionId, source.data.revisionId),
        eq(reviews.status, 'generating'),
      ),
    );
  if (!report) return null;
  const [questions, checked, verified] = await Promise.all([
    db
      .select({ id: qaItems.id, speechIds: qaItems.questionUtteranceIds })
      .from(qaItems)
      .where(
        and(
          eq(qaItems.ownerId, ownerId),
          eq(qaItems.interviewId, interviewId),
          eq(qaItems.revisionId, source.data.revisionId),
        ),
      )
      .orderBy(asc(qaItems.seq)),
    db
      .select({ id: reviewItems.qaItemId })
      .from(reviewItems)
      .where(and(eq(reviewItems.ownerId, ownerId), eq(reviewItems.reviewId, report.id))),
    db
      .select({ id: findings.id, questionId: findings.qaItemId, finding: findings.finding })
      .from(findings)
      .where(
        and(
          eq(findings.ownerId, ownerId),
          eq(findings.reviewId, report.id),
          eq(findings.stage, 'verified'),
          inArray(findings.verdict, ['keep', 'revise']),
        ),
      )
      .orderBy(asc(findings.id)),
  ]);
  const checkedIds = new Set(checked.map(({ id }) => id));
  const visibleQuestions = questions.filter(({ id }) => checkedIds.has(id));
  const speechIds = visibleQuestions.flatMap(({ speechIds }) => speechIds);
  const speech = speechIds.length
    ? await db
        .select({ id: utterances.id, text: utterances.text })
        .from(utterances)
        .where(
          and(
            eq(utterances.ownerId, ownerId),
            eq(utterances.revisionId, source.data.revisionId),
            inArray(utterances.id, speechIds),
          ),
        )
    : [];
  const text = new Map(speech.map(({ id, text }) => [id, text]));
  return {
    checked: visibleQuestions.length,
    total: questions.length,
    items: visibleQuestions
      .flatMap(({ id, speechIds }) =>
        verified
          .filter((row) => row.questionId === id)
          .flatMap((row) =>
            row.finding
              ? [
                  {
                    id: row.id,
                    question: speechIds.map((speechId) => text.get(speechId)).join(' '),
                    claim: row.finding.claim,
                    quote: row.finding.evidence[0]?.quote,
                    priority: previewPriority(row.finding.issueType),
                    suggestion: row.finding.suggestion,
                    clarification:
                      row.finding.issueType === 'insufficient_context'
                        ? row.finding.suggestion
                        : null,
                  },
                ]
              : [],
          ),
      )
      .sort((a, b) => a.priority - b.priority),
  };
}

export async function retryReview(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const job = await currentReviewJob(ctx, projectId, interviewId, revisionId);
  if (!job) throw new AppError('not_found');
  if (job.status === 'failed' && job.lastError === 'review_version_changed') {
    const source = reviewPayload.parse(job.payload);
    const archive = await readReviewArchive(ctx, source);
    if (!archive) throw new AppError('not_found');
    const { projectId, interviewId, revisionId } = source;
    await queueReview(
      ctx,
      { projectId, interviewId, revisionId },
      archive.interview.state.rubricVersion,
      archive.interview.state,
    );
    return;
  }
  await retryFailedJob(ctx, reviewJobType, job.id);
}
