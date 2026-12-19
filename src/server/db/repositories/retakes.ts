import { and, desc, eq, exists, isNotNull, inArray, or, sql } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { findings, qaItems, reviewItems, reviews } from '../schema';

type Filter = { reportId: string } | { qaItemId: string; reviewId?: string } | { skillId: string };

function matchFilter({ db, ownerId }: ServiceContext, filter: Filter) {
  if ('qaItemId' in filter)
    return and(
      eq(qaItems.id, filter.qaItemId),
      filter.reviewId ? eq(reviews.id, filter.reviewId) : undefined,
    );
  if ('reportId' in filter)
    return or(eq(reviews.id, filter.reportId), eq(qaItems.retakeOfReviewId, filter.reportId));
  const evidence = db
    .select({ id: findings.id })
    .from(findings)
    .where(
      and(
        eq(findings.ownerId, ownerId),
        eq(findings.stage, 'verified'),
        inArray(findings.verdict, ['keep', 'revise']),
        sql`${findings.finding}->>'skillId' = ${filter.skillId}`,
        or(
          and(eq(findings.reviewId, reviews.id), eq(findings.qaItemId, qaItems.id)),
          and(
            eq(findings.reviewId, qaItems.retakeOfReviewId),
            eq(findings.qaItemId, qaItems.retakeOfQaItemId),
          ),
        ),
      ),
    );
  return or(sql`${filter.skillId} = ANY(${qaItems.skillIds})`, exists(evidence));
}

export function completedRetakes(
  { db, ownerId }: ServiceContext,
  projectId: string,
  filter?: Filter,
) {
  return db
    .select({
      qaItemId: qaItems.id,
      originalQaId: qaItems.retakeOfQaItemId,
      originalReviewId: qaItems.retakeOfReviewId,
      reviewId: reviews.id,
      completedAt: reviews.completedAt,
    })
    .from(qaItems)
    .innerJoin(
      reviewItems,
      and(
        eq(reviewItems.ownerId, ownerId),
        eq(reviewItems.qaItemId, qaItems.id),
        eq(reviewItems.revisionId, qaItems.revisionId),
      ),
    )
    .innerJoin(
      reviews,
      and(
        eq(reviews.id, reviewItems.reviewId),
        eq(reviews.ownerId, ownerId),
        eq(reviews.projectId, projectId),
        eq(reviews.status, 'completed'),
      ),
    )
    .where(
      and(
        eq(qaItems.ownerId, ownerId),
        isNotNull(qaItems.retakeOfQaItemId),
        filter ? matchFilter({ db, ownerId }, filter) : undefined,
      ),
    )
    .orderBy(desc(reviews.completedAt), desc(reviews.id));
}
