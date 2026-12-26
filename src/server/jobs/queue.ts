import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, gt, inArray, lt, lte, ne, notInArray, or, sql } from 'drizzle-orm';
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
  queueMs: sql<number>`least(2147483647, greatest(0, extract(epoch from (${now} - ${jobs.runAfter})) * 1000))::int`,
  ownerId: jobs.ownerId,
  type: jobs.type,
  step: jobs.step,
  payload: jobs.payload,
  state: jobs.state,
  attempts: jobs.attempts,
  maxAttempts: jobs.maxAttempts,
};

/**
 * Where a queued job stands in its lane (O1-19): how many jobs of the lane are running and how many
 * queued ones the scheduler will claim first, plus seconds until a retry may start. The caller must
 * have checked that the job belongs to the viewer; only these numbers cross owners.
 */
export async function queuePosition(
  db: AppDatabase,
  job: { id: string; runAfter: Date },
  lane: { types: readonly string[] } | { excludeTypes: readonly string[] },
) {
  const inLane =
    'types' in lane
      ? inArray(jobs.type, [...lane.types])
      : notInArray(jobs.type, [...lane.excludeTypes]);
  const [row] = await db
    .select({
      running: count(sql`case when ${jobs.status} = 'running' then 1 end`),
      ahead: count(
        sql`case when ${jobs.status} = 'queued' and (${jobs.runAfter}, ${jobs.id}) < (${job.runAfter}::timestamptz, ${job.id}::uuid) then 1 end`,
      ),
      wait: sql<number>`greatest(0, ceil(extract(epoch from (${job.runAfter}::timestamptz - ${now}))))::int`,
      waited: sql<number>`greatest(0, floor(extract(epoch from (${now} - ${job.runAfter}::timestamptz))))::int`,
    })
    .from(jobs)
    .where(
      and(
        inLane,
        ne(jobs.id, job.id),
        or(
          eq(jobs.status, 'running'),
          and(
            eq(jobs.status, 'queued'),
            lt(jobs.runAfter, sql`${job.runAfter}::timestamptz + interval '1 millisecond'`),
          ),
        ),
      ),
    );
  return {
    running: row?.running ?? 0,
    ahead: row?.ahead ?? 0,
    retryInSeconds: row?.wait ?? 0,
    waitedSeconds: row?.waited ?? 0,
  };
}

export interface IdlePolicy {
  deferTo: readonly string[];
  maxRunning: number;
  preferMaterial?: boolean;
}

export async function claimNextJob(
  db: AppDatabase,
  workerId: string,
  types: readonly string[],
  policy?: IdlePolicy,
) {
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
        .orderBy(
          ...(policy?.preferMaterial
            ? [sql`case when ${jobs.payload}->>'material' = 'true' then 0 else 1 end`]
            : []),
          asc(jobs.runAfter),
          asc(jobs.id),
        )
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
      if (policy) {
        // Hold this short scheduling lock only while admitting speculative work. The
        // foreground lanes never acquire it, even when more than one worker runs.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'idle:' + types.join(',')}))`);
        const [priority] = await tx
          .select({ id: jobs.id })
          .from(jobs)
          .where(
            and(
              inArray(jobs.type, [...policy.deferTo]),
              or(
                and(eq(jobs.status, 'queued'), lte(jobs.runAfter, now)),
                and(eq(jobs.status, 'running'), gt(jobs.heartbeatAt, expiredBefore)),
              ),
            ),
          )
          .limit(1);
        if (priority) return null;
        const [running] = await tx
          .select({ active: count() })
          .from(jobs)
          .where(
            and(
              inArray(jobs.type, [...types]),
              eq(jobs.status, 'running'),
              gt(jobs.heartbeatAt, expiredBefore),
            ),
          );
        if ((running?.active ?? 0) >= policy.maxRunning) return null;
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
