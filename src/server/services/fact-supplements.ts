import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requestedSupplement, supplementText } from '../../lib/fact-supplement';
import { analyzeSupplement } from '../agents/reviewer/supplement';
import type { generateStructured } from '../ai';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { projectScope } from '../db/repositories/projects';
import {
  factSupplements,
  findings,
  jobs,
  learningTasks,
  projects,
  qaItems,
  reviews,
} from '../db/schema';
import { AppError } from '../errors';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { reviewDetail } from './review-detail';

export const supplementJobType = 'review.supplement';
const targetSchema = z.strictObject({
  projectId: z.uuid(),
  reviewId: z.uuid(),
  findingId: z.uuid(),
  id: z.uuid(),
});
export type SupplementTarget = z.infer<typeof targetSchema>;

function scope(ownerId: string, t: SupplementTarget) {
  return and(
    eq(factSupplements.ownerId, ownerId),
    eq(factSupplements.projectId, t.projectId),
    eq(factSupplements.reviewId, t.reviewId),
    eq(factSupplements.findingId, t.findingId),
    eq(factSupplements.id, t.id),
  );
}

export async function addSupplement(ctx: ServiceContext, target: SupplementTarget, input: unknown) {
  const text = supplementText.safeParse(input);
  if (!targetSchema.safeParse(target).success || !text.success) throw new AppError('validation');
  const { projectId, reviewId, findingId, id } = target;
  const [source] = await ctx.db
    .select({ finding: findings })
    .from(findings)
    .innerJoin(
      reviews,
      and(
        eq(reviews.ownerId, ctx.ownerId),
        eq(reviews.id, findings.reviewId),
        eq(reviews.projectId, projectId),
        eq(reviews.status, 'completed'),
      ),
    )
    .innerJoin(
      projects,
      and(eq(projects.id, reviews.projectId), projectScope(ctx.ownerId, projectId)),
    )
    .where(
      and(
        eq(findings.ownerId, ctx.ownerId),
        eq(findings.reviewId, reviewId),
        eq(findings.id, findingId),
        eq(findings.stage, 'verified'),
      ),
    );
  const f = source?.finding;
  const kind = f?.verdict && requestedSupplement({ verdict: f.verdict, action: f.nextAction });
  if (!f || !kind) throw new AppError('not_found');
  return ctx.db.transaction(async (db) => {
    const [created] = await db
      .insert(factSupplements)
      .values({
        ...target,
        ownerId: ctx.ownerId,
        qaItemId: f.qaItemId,
        skillId: f.finding?.skillId,
        kind,
        text: text.data,
      })
      .onConflictDoNothing({ target: factSupplements.id })
      .returning({ id: factSupplements.id });
    if (!created) {
      const [prior] = await db
        .select({ text: factSupplements.text })
        .from(factSupplements)
        .where(scope(ctx.ownerId, target));
      if (!prior) throw new AppError('not_found');
      if (prior.text !== text.data) throw new AppError('conflict');
    }
    return enqueueJob(
      { ...ctx, db },
      { type: supplementJobType, idempotencyKey: id, payload: target, maxAttempts: 2 },
    );
  });
}
export function reportSupplements(
  { db, ownerId }: ServiceContext,
  projectId: string,
  reviewId: string,
) {
  return db
    .select({
      id: factSupplements.id,
      findingId: factSupplements.findingId,
      kind: factSupplements.kind,
      text: factSupplements.text,
      createdAt: factSupplements.createdAt,
      analysis: factSupplements.analysis,
      status: jobs.status,
      lastError: jobs.lastError,
    })
    .from(factSupplements)
    .leftJoin(
      jobs,
      and(
        eq(jobs.ownerId, ownerId),
        eq(jobs.type, supplementJobType),
        eq(
          jobs.idempotencyKey,
          sql`${factSupplements.ownerId}::text || '/' || ${factSupplements.id}::text`,
        ),
      ),
    )
    .where(
      and(
        eq(factSupplements.ownerId, ownerId),
        eq(factSupplements.projectId, projectId),
        eq(factSupplements.reviewId, reviewId),
      ),
    )
    .orderBy(asc(factSupplements.createdAt), asc(factSupplements.id));
}

// Pin the notes for this exact question family when the new interview starts.
export function questionSupplements(
  { db, ownerId }: ServiceContext,
  projectId: string,
  qaItemId: string,
) {
  return db
    .select({
      id: factSupplements.id,
      reviewId: factSupplements.reviewId,
      findingId: factSupplements.findingId,
      kind: factSupplements.kind,
      text: factSupplements.text,
    })
    .from(factSupplements)
    .innerJoin(qaItems, and(eq(qaItems.id, factSupplements.qaItemId), eq(qaItems.ownerId, ownerId)))
    .where(
      and(
        eq(factSupplements.ownerId, ownerId),
        eq(factSupplements.projectId, projectId),
        or(eq(qaItems.id, qaItemId), eq(qaItems.retakeOfQaItemId, qaItemId)),
      ),
    )
    .orderBy(asc(factSupplements.createdAt), asc(factSupplements.id));
}
export async function retrySupplement(ctx: ServiceContext, target: SupplementTarget) {
  if (!targetSchema.safeParse(target).success) throw new AppError('validation');
  const [note] = await ctx.db
    .select({ id: factSupplements.id })
    .from(factSupplements)
    .where(scope(ctx.ownerId, target));
  if (!note) throw new AppError('not_found');
  const job = await findJobByKey(ctx, supplementJobType, note.id);
  if (!job) throw new AppError('not_found');
  await retryFailedJob(ctx, supplementJobType, job.id);
}

export function createSupplementHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const parsed = targetSchema.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('supplement_invalid', false);
    const t = parsed.data;
    const [note] = await ctx.db.select().from(factSupplements).where(scope(ctx.ownerId, t));
    if (!note) throw new JobFailure('supplement_missing', false);
    const done = { status: 'succeeded' as const, step: 'saved', state: { supplementId: t.id } };
    if (note.analysis) return done;
    const report = await reviewDetail(ctx, t.projectId, t.reviewId);
    const q = report?.questions.find((q) => q.id === note.qaItemId);
    const f = q?.findings.find((f) => f.id === t.findingId);
    if (!report || !q || !f || requestedSupplement(f) !== note.kind)
      throw new JobFailure('supplement_source_missing', false);
    const text = (ids: string[], role: 'candidate' | 'interviewer') =>
      report.speech
        .filter((u) => ids.includes(u.id) && u.role === role)
        .map((u) => u.text)
        .join('\n');
    const analysis = await analyzeSupplement(
      {
        earlierTurns: report.questions
          .slice(0, report.questions.indexOf(q))
          .filter((previous) => previous.main === q.main)
          .map((previous) => ({
            question: text(previous.questionIds, 'interviewer'),
            answer: text(previous.answerIds, 'candidate'),
          })),
        question: text(q.questionIds, 'interviewer'),
        answer: text(q.answerIds, 'candidate'),
        originalFeedback: f.claim || f.reason || '',
        criterion: f.criterion,
        kind: note.kind,
        postInterviewText: note.text,
      },
      { ...ctx, related: { type: 'fact_supplement', id: t.id } },
      signal,
      generate,
    );
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: 'saved', state: done.state }, db);
      await db
        .update(factSupplements)
        .set({ analysis })
        .where(and(scope(ctx.ownerId, t), isNull(factSupplements.analysis)));
      await db
        .update(learningTasks)
        .set({ status: 'completed' })
        .where(
          and(
            eq(learningTasks.ownerId, ctx.ownerId),
            eq(learningTasks.projectId, t.projectId),
            eq(learningTasks.originFindingId, t.findingId),
            eq(learningTasks.activity, note.kind === 'experience' ? 'supply_facts' : 'clarify'),
            eq(learningTasks.status, 'pending'),
          ),
        );
    });
    return done;
  };
}
