import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, inArray, lte, or, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '../db/client';
import { jobs } from '../db/schema';
import {
  JobFailure,
  jobOutcomeSchema,
  jobProgressSchema,
  type JobOutcome,
  type JobProgress,
} from './types';

export const leaseDurationMs = 30_000;
const now = sql`statement_timestamp()`;
const expiredBefore = sql`${now} - ${leaseDurationMs} * interval '1 millisecond'`;
const released = { lockedBy: null, heartbeatAt: null, claimToken: null };

const workFields = {
  id: jobs.id,
  ownerId: jobs.ownerId,
  type: jobs.type,
  step: jobs.step,
  payload: jobs.payload,
  state: jobs.state,
  attempts: jobs.attempts,
  maxAttempts: jobs.maxAttempts,
};

export async function claimNextJob(db: AppDatabase, workerId: string, types: readonly string[]) {
  if (!types.length) return null;
  for (;;) {
    const result = await db.transaction(async (tx) => {
      // Scheduling spans owners. All subsequent writes use the owner from this locked row.
      const [candidate] = await tx
        .select({
          id: jobs.id,
          ownerId: jobs.ownerId,
          attempts: jobs.attempts,
          maxAttempts: jobs.maxAttempts,
        })
        .from(jobs)
        .where(
          and(
            inArray(jobs.type, [...types]),
            or(
              and(eq(jobs.status, 'queued'), lte(jobs.runAfter, now)),
              and(eq(jobs.status, 'running'), lte(jobs.heartbeatAt, expiredBefore)),
            ),
          ),
        )
        .orderBy(asc(jobs.runAfter), asc(jobs.id))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!candidate) return null;
      const ownedRow = and(eq(jobs.id, candidate.id), eq(jobs.ownerId, candidate.ownerId));
      if (candidate.attempts >= candidate.maxAttempts) {
        await tx
          .update(jobs)
          .set({ ...released, status: 'failed', lastError: 'lease_expired' })
          .where(ownedRow);
        return 'exhausted' as const;
      }
      const claimToken = randomUUID();
      const [job] = await tx
        .update(jobs)
        .set({
          status: 'running',
          attempts: sql`${jobs.attempts} + 1`,
          lockedBy: workerId,
          claimToken,
          heartbeatAt: now,
        })
        .where(ownedRow)
        .returning(workFields);
      if (!job) throw new Error('The locked job was not available.');
      return { ...job, lockedBy: workerId, claimToken };
    });
    if (result !== 'exhausted') return result;
  }
}

export type ClaimedJob = NonNullable<Awaited<ReturnType<typeof claimNextJob>>>;

export class JobLeaseLost extends Error {
  constructor() {
    super('This execution no longer owns the job lease.');
  }
}

/** Reject late writes even before a new worker has reclaimed an expired lease. */
async function updateClaim(
  db: AppDatabase,
  job: ClaimedJob,
  changes: PgUpdateSetSource<typeof jobs>,
) {
  const [updated] = await db
    .update(jobs)
    .set(changes)
    .where(
      and(
        eq(jobs.id, job.id),
        eq(jobs.ownerId, job.ownerId),
        eq(jobs.status, 'running'),
        eq(jobs.claimToken, job.claimToken),
        eq(jobs.lockedBy, job.lockedBy),
        gt(jobs.heartbeatAt, expiredBefore),
      ),
    )
    .returning({ id: jobs.id });
  if (!updated) throw new JobLeaseLost();
}

export function heartbeat(db: AppDatabase, job: ClaimedJob) {
  return updateClaim(db, job, { heartbeatAt: now });
}

export function saveCheckpoint(db: AppDatabase, job: ClaimedJob, progress: JobProgress) {
  const parsed = jobProgressSchema.safeParse(progress);
  if (!parsed.success) throw new JobFailure('invalid_checkpoint', false);
  return updateClaim(db, job, parsed.data);
}

export function finishJob(db: AppDatabase, job: ClaimedJob, outcome: JobOutcome) {
  const parsed = jobOutcomeSchema.safeParse(outcome);
  if (!parsed.success) throw new JobFailure('invalid_job_outcome', false);
  if (parsed.data.status === 'queued') {
    const { step, state, delaySeconds } = parsed.data;
    return updateClaim(db, job, {
      ...released,
      status: 'queued',
      step,
      state,
      attempts: 0,
      lastError: null,
      runAfter: sql`${now} + ${delaySeconds} * interval '1 second'`,
    });
  }
  return updateClaim(db, job, {
    ...released,
    ...parsed.data,
    lastError: null,
    claimToken: parsed.data.status === 'awaiting_user' ? job.claimToken : null,
  });
}

export function failJob(db: AppDatabase, job: ClaimedJob, failure: JobFailure) {
  const retry = failure.retryable && job.attempts < job.maxAttempts;
  const delaySeconds = Math.min(60, 2 ** (job.attempts - 1));
  return updateClaim(db, job, {
    ...released,
    status: retry ? 'queued' : 'failed',
    lastError: failure.code,
    runAfter: retry ? sql`${now} + ${delaySeconds} * interval '1 second'` : undefined,
  });
}
