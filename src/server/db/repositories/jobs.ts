import { and, eq, inArray, sql } from 'drizzle-orm';
import type { EnqueueJobInput } from '../../jobs/types';
import type { ServiceContext } from '../../services/context';
import { jobs } from '../schema';

export async function findJobByKey({ db, ownerId }: ServiceContext, type: string, key: string) {
  const [job] = await db
    .select({ id: jobs.id, status: jobs.status, lastError: jobs.lastError })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        eq(jobs.type, type),
        eq(jobs.idempotencyKey, ownerId + '/' + key),
      ),
    );
  return job ?? null;
}

export async function retryFailedJob(
  { db, ownerId }: ServiceContext,
  type: string,
  id: string,
  freshBudget = false,
) {
  await db
    .update(jobs)
    .set({
      ...(freshBudget && { state: sql`${jobs.state} || '{"freshBudget":true}'::jsonb` }),
      status: 'queued',
      attempts: 0,
      lastError: null,
      runAfter: sql`statement_timestamp()`,
    })
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        eq(jobs.type, type),
        eq(jobs.id, id),
        inArray(jobs.status, ['failed', 'cancelled']),
      ),
    );
}

export async function insertOrFindJob(ctx: ServiceContext, data: EnqueueJobInput): Promise<string> {
  const idempotencyKey = ctx.ownerId + '/' + data.idempotencyKey;
  const [created] = await ctx.db
    .insert(jobs)
    .values({ ...data, ownerId: ctx.ownerId, idempotencyKey })
    .onConflictDoNothing({ target: [jobs.type, jobs.idempotencyKey] })
    .returning({ id: jobs.id });
  if (created) return created.id;

  const [existing] = await ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, data.type),
        eq(jobs.idempotencyKey, idempotencyKey),
      ),
    );
  if (!existing) throw new Error('Unable to resolve the queued job.');
  return existing.id;
}

export async function findJobStatus(ctx: ServiceContext, jobId: string) {
  const [job] = await ctx.db
    .select({
      id: jobs.id,
      type: jobs.type,
      status: jobs.status,
      step: jobs.step,
      attempts: jobs.attempts,
      maxAttempts: jobs.maxAttempts,
      runAfter: jobs.runAfter,
      lastError: jobs.lastError,
      updatedAt: jobs.updatedAt,
      waitToken: sql<
        string | null
      >`CASE WHEN ${jobs.status} = 'awaiting_user' THEN ${jobs.claimToken} END`,
    })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, jobId)));
  return job ?? null;
}

/** A confirmation belongs to the specific pause the owner saw, even if the same step recurs. */
export async function requeueWaitingJob(ctx: ServiceContext, jobId: string, waitToken: string) {
  const [resumed] = await ctx.db
    .update(jobs)
    .set({
      status: 'queued',
      attempts: 0,
      claimToken: null,
      lastError: null,
      runAfter: sql`statement_timestamp()`,
    })
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.id, jobId),
        eq(jobs.status, 'awaiting_user'),
        eq(jobs.claimToken, waitToken),
      ),
    )
    .returning({ id: jobs.id });
  return Boolean(resumed);
}

export async function cancelActiveJob(ctx: ServiceContext, jobId: string) {
  const [cancelled] = await ctx.db
    .update(jobs)
    .set({ status: 'cancelled', lockedBy: null, heartbeatAt: null, claimToken: null })
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.id, jobId),
        inArray(jobs.status, ['queued', 'running', 'awaiting_user']),
      ),
    )
    .returning({ id: jobs.id });
  return Boolean(cancelled);
}
