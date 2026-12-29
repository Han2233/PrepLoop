import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { ReviewResult } from '../../pipelines/review';
import type { ProductReviewResult } from '../../pipelines/review/product-review';
import type { ServiceContext } from '../../services/context';
import {
  findings,
  interviews,
  learningTasks,
  projects,
  qaItems,
  reviewItems,
  reviews,
  transcripts,
  transcriptRevisions,
  utterances,
} from '../schema';
import { newestReport } from './interviews';

export function listPendingReviewActions(ctx: ServiceContext) {
  const { db, ownerId } = ctx;
  return db
    .select({
      findingId: findings.id,
      reviewId: findings.reviewId,
      qaItemId: findings.qaItemId,
      skillId: learningTasks.skillId,
      projectId: projects.id,
      projectTitle: projects.title,
      interviewedAt: interviews.startedAt,
      activity: learningTasks.activity,
      instruction: learningTasks.instruction,
    })
    .from(interviews)
    .innerJoin(projects, and(eq(projects.id, interviews.projectId), eq(projects.ownerId, ownerId)))
    .innerJoin(
      findings,
      and(
        eq(findings.reviewId, newestReport(ctx, interviews.projectId, interviews.id)),
        eq(findings.ownerId, ownerId),
        eq(findings.stage, 'verified'),
        inArray(findings.verdict, ['keep', 'revise']),
      ),
    )
    .innerJoin(
      learningTasks,
      and(
        eq(learningTasks.originFindingId, findings.id),
        eq(learningTasks.ownerId, ownerId),
        eq(learningTasks.projectId, projects.id),
      ),
    )
    .where(
      and(
        eq(interviews.ownerId, ownerId),
        isNull(projects.archivedAt),
        eq(learningTasks.origin, 'finding'),
        eq(learningTasks.status, 'pending'),
      ),
    )
    .orderBy(desc(interviews.startedAt), learningTasks.createdAt, learningTasks.id);
}

export async function readReviewArchive(
  { db, ownerId }: ServiceContext,
  source: { projectId: string; interviewId: string; revisionId: string },
) {
  const { projectId, interviewId, revisionId } = source;
  const [row] = await db
    .select({
      interview: interviews,
      kind: transcriptRevisions.kind,
      mediaAssetId: transcripts.mediaAssetId,
      revisionNo: transcriptRevisions.revisionNo,
    })
    .from(transcriptRevisions)
    .leftJoin(
      transcripts,
      and(
        eq(transcripts.id, transcriptRevisions.transcriptId),
        eq(transcripts.ownerId, ownerId),
        eq(transcripts.interviewId, interviewId),
        eq(transcripts.projectId, projectId),
      ),
    )
    .innerJoin(
      interviews,
      and(
        eq(interviews.id, transcriptRevisions.interviewId),
        eq(interviews.ownerId, ownerId),
        eq(interviews.projectId, projectId),
      ),
    )
    .where(
      and(
        eq(transcriptRevisions.ownerId, ownerId),
        eq(transcriptRevisions.id, revisionId),
        eq(transcriptRevisions.interviewId, interviewId),
        isNotNull(transcriptRevisions.confirmedForReviewAt),
      ),
    );
  if (!row) return null;
  const [items, speech] = await Promise.all([
    db
      .select()
      .from(qaItems)
      .where(
        and(
          eq(qaItems.ownerId, ownerId),
          eq(qaItems.interviewId, interviewId),
          eq(qaItems.revisionId, revisionId),
        ),
      )
      .orderBy(qaItems.seq),
    db
      .select()
      .from(utterances)
      .where(
        and(
          eq(utterances.ownerId, ownerId),
          eq(utterances.interviewId, interviewId),
          eq(utterances.revisionId, revisionId),
        ),
      )
      .orderBy(utterances.seq),
  ]);
  return { ...row, items, speech };
}

export async function reserveReview(
  { db, ownerId }: ServiceContext,
  data: Omit<typeof reviews.$inferInsert, 'ownerId'>,
) {
  const [created] = await db
    .insert(reviews)
    .values({ ...data, ownerId })
    .onConflictDoNothing({ target: [reviews.ownerId, reviews.idempotencyKey] })
    .returning();
  if (created) return created;
  const [existing] = await db
    .select()
    .from(reviews)
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.idempotencyKey, data.idempotencyKey),
        eq(reviews.projectId, data.projectId),
        eq(reviews.interviewId, data.interviewId),
        eq(reviews.revisionId, data.revisionId),
      ),
    );
  if (!existing) throw new Error('Unable to resolve review.');
  return existing;
}

export function savedReviewItems({ db, ownerId }: ServiceContext, reviewId: string) {
  return db
    .select({ qaItemId: reviewItems.qaItemId })
    .from(reviewItems)
    .where(and(eq(reviewItems.ownerId, ownerId), eq(reviewItems.reviewId, reviewId)));
}

/** The caller checkpoints this entire question in one transaction under its job lease. */
export async function saveReviewItem(
  { db, ownerId }: ServiceContext,
  reviewId: string,
  result: ReviewResult | ProductReviewResult,
) {
  const { qaItemId, revisionId } = result.source;
  const common = { ownerId, reviewId, qaItemId };
  const [saved] = await db
    .insert(reviewItems)
    .values({
      ...common,
      revisionId,
      status: result.status,
      criteria: result.criteria,
      retrievalSnapshot: result.retrieval,
      calls: result.calls,
    })
    .onConflictDoNothing({
      target: [reviewItems.ownerId, reviewItems.reviewId, reviewItems.qaItemId],
    })
    .returning({ id: reviewItems.qaItemId });
  if (!saved || !result.draft.length) return;
  const draftIds = new Map(result.draft.map((d) => [d.draftId, randomUUID()]));
  await db.insert(findings).values(
    result.draft.map((d) => ({
      ...common,
      id: draftIds.get(d.draftId)!,
      stage: 'draft' as const,
      proposal: d.proposal,
      finding: d.finding,
      validationErrors: d.validationErrors,
    })),
  );
  await db.insert(findings).values(
    result.verified.map((v) => ({
      ...common,
      stage: 'verified' as const,
      draftFindingId: draftIds.get(v.draftId)!,
      decision: v.decision,
      finding: v.finding,
      validationErrors: v.validationErrors,
      verdict: v.verdict,
      verdictReason: v.reason,
      nextAction: v.nextAction,
    })),
  );
}

export async function readCompletedReview(
  { db, ownerId }: ServiceContext,
  projectId: string,
  id: string,
) {
  const [report] = await db
    .select()
    .from(reviews)
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.projectId, projectId),
        eq(reviews.id, id),
        eq(reviews.status, 'completed'),
      ),
    );
  if (!report) return null;
  const [items, entries] = await Promise.all([
    db
      .select({ item: reviewItems, qa: qaItems })
      .from(reviewItems)
      .innerJoin(
        qaItems,
        and(
          eq(qaItems.ownerId, ownerId),
          eq(qaItems.revisionId, report.revisionId),
          eq(qaItems.id, reviewItems.qaItemId),
        ),
      )
      .where(and(eq(reviewItems.ownerId, ownerId), eq(reviewItems.reviewId, id)))
      .orderBy(qaItems.seq),
    db
      .select()
      .from(findings)
      .where(and(eq(findings.ownerId, ownerId), eq(findings.reviewId, id))),
  ]);
  return { report, items, findings: entries };
}
