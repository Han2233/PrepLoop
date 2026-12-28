import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { jobs, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { claimNextJob, finishJob, saveCheckpoint } from '../jobs/queue';
import type { ServiceContext } from './context';
import { computeJobFingerprint, getOwnerJobSnapshot } from './job-watcher';
import { cancelJob, enqueueJob } from './jobs';

async function createOwner(db: ServiceContext['db'], label: string): Promise<ServiceContext> {
  const [user] = await db
    .insert(users)
    .values({ displayName: label, email: `${label}@example.test` })
    .returning({ id: users.id });
  return { db, ownerId: user!.id };
}

databaseTest(
  'returns a deterministic empty snapshot when the owner has no active or recent jobs',
  async ({ db }) => {
    const owner = await createOwner(db, 'watcher-empty');
    const first = await getOwnerJobSnapshot(owner);
    const second = await getOwnerJobSnapshot(owner);

    expect(first).toEqual({
      fingerprint: computeJobFingerprint([]),
      activeCount: 0,
      jobs: [],
    });
    expect(second.fingerprint).toBe(first.fingerprint);
  },
);

databaseTest(
  'tracks active jobs, changes fingerprint on step and completion transitions, and drops old finished jobs',
  async ({ db }) => {
    const owner = await createOwner(db, 'watcher-lifecycle');
    const emptySnapshot = await getOwnerJobSnapshot(owner);

    const jobId = await enqueueJob(owner, {
      type: 'review.generate',
      idempotencyKey: 'review-1',
      payload: {},
    });

    const queuedSnapshot = await getOwnerJobSnapshot(owner);
    expect(queuedSnapshot.activeCount).toBe(1);
    expect(queuedSnapshot.jobs).toEqual([
      {
        id: jobId,
        type: 'review.generate',
        status: 'queued',
        step: 'start',
        updatedAt: expect.any(String),
      },
    ]);
    expect(queuedSnapshot.fingerprint).not.toBe(emptySnapshot.fingerprint);

    const claimed = await claimNextJob(db, 'worker-1', ['review.generate']);
    expect(claimed?.id).toBe(jobId);

    const runningSnapshot = await getOwnerJobSnapshot(owner);
    expect(runningSnapshot.activeCount).toBe(1);
    expect(runningSnapshot.jobs[0]).toMatchObject({
      id: jobId,
      status: 'running',
      step: 'start',
    });
    expect(runningSnapshot.fingerprint).not.toBe(queuedSnapshot.fingerprint);

    await saveCheckpoint(db, claimed!, { step: 'verifying', state: {} });
    const checkpointSnapshot = await getOwnerJobSnapshot(owner);
    expect(checkpointSnapshot.activeCount).toBe(1);
    expect(checkpointSnapshot.jobs[0]).toMatchObject({
      id: jobId,
      status: 'running',
      step: 'verifying',
    });
    expect(checkpointSnapshot.fingerprint).not.toBe(runningSnapshot.fingerprint);

    await finishJob(db, claimed!, { status: 'succeeded', step: 'done', state: {} });
    const succeededSnapshot = await getOwnerJobSnapshot(owner);
    expect(succeededSnapshot.activeCount).toBe(0);
    expect(succeededSnapshot.jobs).toHaveLength(1);
    expect(succeededSnapshot.jobs[0]).toMatchObject({
      id: jobId,
      status: 'succeeded',
      step: 'done',
    });
    expect(succeededSnapshot.fingerprint).not.toBe(checkpointSnapshot.fingerprint);
    expect(succeededSnapshot.fingerprint).not.toBe(emptySnapshot.fingerprint);

    // Once a finished job ages past the 2-minute window, it falls out of the snapshot.
    await db
      .update(jobs)
      .set({ updatedAt: sql`statement_timestamp() - interval '3 minutes'` })
      .where(eq(jobs.id, jobId));
    const agedSnapshot = await getOwnerJobSnapshot(owner);
    expect(agedSnapshot.activeCount).toBe(0);
    expect(agedSnapshot.jobs).toEqual([]);
    expect(agedSnapshot.fingerprint).toBe(emptySnapshot.fingerprint);

    // An active job older than 2 minutes stays visible until it reaches a terminal state.
    const longRunningId = await enqueueJob(owner, {
      type: 'lesson.generate',
      idempotencyKey: 'lesson-long',
      payload: {},
    });
    await db
      .update(jobs)
      .set({ updatedAt: sql`statement_timestamp() - interval '10 minutes'` })
      .where(eq(jobs.id, longRunningId));
    const stillActive = await getOwnerJobSnapshot(owner);
    expect(stillActive.activeCount).toBe(1);
    expect(stillActive.jobs.map((job) => job.id)).toEqual([longRunningId]);

    // Cancelling the active job immediately updates the fingerprint while remaining recent.
    expect(await cancelJob(owner, longRunningId)).toBe(true);
    const cancelledSnapshot = await getOwnerJobSnapshot(owner);
    expect(cancelledSnapshot.activeCount).toBe(0);
    expect(cancelledSnapshot.jobs[0]).toMatchObject({ id: longRunningId, status: 'cancelled' });
    expect(cancelledSnapshot.fingerprint).not.toBe(stillActive.fingerprint);
  },
);

databaseTest(
  'enforces strict owner isolation so another user jobs never appear or change fingerprint',
  async ({ db }) => {
    const userA = await createOwner(db, 'watcher-user-a');
    const userB = await createOwner(db, 'watcher-user-b');

    const jobA = await enqueueJob(userA, {
      type: 'interview.step',
      idempotencyKey: 'a-1',
      payload: {},
    });
    const baselineA = await getOwnerJobSnapshot(userA);
    expect(baselineA.activeCount).toBe(1);
    expect(baselineA.jobs.map((job) => job.id)).toEqual([jobA]);

    // User B enqueues, runs, and finishes jobs; User A's snapshot and fingerprint stay identical.
    const jobB1 = await enqueueJob(userB, {
      type: 'lesson.generate',
      idempotencyKey: 'b-1',
      payload: {},
    });
    const jobB2 = await enqueueJob(userB, {
      type: 'review.generate',
      idempotencyKey: 'b-2',
      payload: {},
    });
    const claimedB1 = await claimNextJob(db, 'worker-b', ['lesson.generate']);
    expect(claimedB1?.id).toBe(jobB1);
    await finishJob(db, claimedB1!, { status: 'succeeded', step: 'done', state: {} });

    const afterBChanges = await getOwnerJobSnapshot(userA);
    expect(afterBChanges).toEqual(baselineA);
    expect(afterBChanges.jobs.some((job) => job.id === jobB1 || job.id === jobB2)).toBe(false);

    const snapshotB = await getOwnerJobSnapshot(userB);
    expect(snapshotB.activeCount).toBe(1);
    expect(snapshotB.jobs.map((job) => job.id).sort()).toEqual([jobB1, jobB2].sort());
    expect(snapshotB.jobs.some((job) => job.id === jobA)).toBe(false);
    expect(snapshotB.fingerprint).not.toBe(baselineA.fingerprint);
  },
);
