import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { jobs, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import type { ServiceContext } from '../services/context';
import { cancelJob, enqueueJob, getJobStatus, resumeJob } from '../services/jobs';
import { claimNextJob, failJob, finishJob, heartbeat, JobLeaseLost, saveCheckpoint } from './queue';
import { JobFailure, type JobOutcome } from './types';
import { registerJobHandlers, runNextJob, type JobHandler } from './worker';

const queueTest = databaseTest.extend('owner', async ({ db }) => {
  const [user] = await db
    .insert(users)
    .values({ email: 'owner@example.test', displayName: 'Owner' })
    .returning({ id: users.id });
  return { db, ownerId: user!.id };
});
const input = { type: 'test.review', idempotencyKey: 'revision-1', payload: { source: 'first' } };
const types = [input.type];
const done: JobOutcome = { status: 'succeeded', step: 'done', state: {} };
const pause: JobOutcome = {
  status: 'awaiting_user',
  step: 'confirm',
  state: { reference: 'saved' },
};

it('registers handlers by the same canonical type as producers and rejects ambiguous registrations', () => {
  const handler: JobHandler = async () => done;
  expect(registerJobHandlers([[' test.review ', handler]]).get(input.type)).toBe(handler);
  expect(() =>
    registerJobHandlers([
      [input.type, handler],
      [' ' + input.type, handler],
    ]),
  ).toThrow('Duplicate job handler');
  expect(() => registerJobHandlers([[' ', handler]])).toThrow();
});

async function expire(ctx: ServiceContext, id: string) {
  await ctx.db
    .update(jobs)
    .set({ heartbeatAt: new Date(0) })
    .where(and(eq(jobs.id, id), eq(jobs.ownerId, ctx.ownerId)));
}

queueTest(
  'deduplicates per owner and type, keeps the original payload and isolates job status and actions',
  async ({ owner, db }) => {
    const [other] = await db
      .insert(users)
      .values({ email: 'other@example.test', displayName: 'Other' })
      .returning();
    const stranger = { db, ownerId: other!.id };
    const id = await enqueueJob(owner, input);
    expect(await enqueueJob(owner, { ...input, payload: { source: 'changed' } })).toBe(id);
    expect(await enqueueJob(stranger, input)).not.toBe(id);
    expect(await enqueueJob(owner, { ...input, type: 'test.lesson' })).not.toBe(id);
    const forged = { ...input, ownerId: stranger.ownerId };
    await expect(enqueueJob(owner, forged)).rejects.toThrow();
    expect(await getJobStatus(stranger, id)).toBeNull();
    expect(await getJobStatus(owner, 'invalid-id')).toBeNull();
    expect(await cancelJob(stranger, id)).toBe(false);
    expect(await cancelJob(owner, 'invalid-id')).toBe(false);
    expect(await resumeJob(stranger, id, randomUUID())).toBe(false);
    expect(await resumeJob(owner, id, 'invalid-token')).toBe(false);
    const status = await getJobStatus(owner, id);
    expect(status).toMatchObject({
      id,
      status: 'queued',
      step: 'start',
      attempts: 0,
      waitToken: null,
    });
    for (const field of ['payload', 'state', 'ownerId', 'claimToken', 'lockedBy', 'idempotencyKey'])
      expect(status).not.toHaveProperty(field);
    expect(await claimNextJob(db, 'worker', ['unregistered'])).toBeNull();
    const [row] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(row?.payload).toEqual(input.payload);
  },
);

queueTest(
  'executes one handler when two workers compete for one queued job',
  async ({ owner, db }) => {
    const id = await enqueueJob(owner, input);
    const handler = vi.fn<JobHandler>(async () => done);
    const handlers = registerJobHandlers([[input.type, handler]]);
    const claimed = await Promise.all([
      runNextJob(db, 'worker-a', handlers),
      runNextJob(db, 'worker-b', handlers),
    ]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(await getJobStatus(owner, id)).toMatchObject({ status: 'succeeded', attempts: 1 });
  },
);

queueTest(
  'rejects invalid JSON at enqueue, checkpoint and completion; the database requires a valid lease',
  async ({ owner, db }) => {
    const invalid = { value: Number.NaN };
    await expect(enqueueJob(owner, { ...input, payload: invalid })).rejects.toThrow();
    const id = await enqueueJob(owner, input);
    await expect(
      db.update(jobs).set({ status: 'running' }).where(eq(jobs.id, id)),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
    const badCheckpoint: JobHandler = async ({ checkpoint }) => {
      await checkpoint({ step: 'next', state: invalid });
      return done;
    };
    await runNextJob(db, 'worker', registerJobHandlers([[input.type, badCheckpoint]]));
    expect(await getJobStatus(owner, id)).toMatchObject({
      status: 'failed',
      step: 'start',
      lastError: 'invalid_checkpoint',
    });
    const next = await enqueueJob(owner, { ...input, idempotencyKey: 'invalid-output' });
    await runNextJob(
      db,
      'worker',
      registerJobHandlers([[input.type, async () => ({ ...done, state: invalid })]]),
    );
    expect(await getJobStatus(owner, next)).toMatchObject({
      status: 'failed',
      step: 'start',
      lastError: 'invalid_job_outcome',
    });
  },
);

queueTest(
  'heartbeats protect a live lease, checkpoints survive takeover and late writers lose access',
  async ({ owner, db }) => {
    const id = await enqueueJob(owner, input);
    const original = (await claimNextJob(db, 'same-worker', types))!;
    const progress = { step: 'poll', state: { providerTaskId: 'synthetic-task' } };
    await saveCheckpoint(db, original, progress);
    await db
      .update(jobs)
      .set({ heartbeatAt: sql`statement_timestamp() - interval '10 seconds'` })
      .where(eq(jobs.id, id));
    await heartbeat(db, original);
    expect(await claimNextJob(db, 'second-worker', types)).toBeNull();
    await expire(owner, id);
    await expect(heartbeat(db, original)).rejects.toBeInstanceOf(JobLeaseLost);
    await expect(saveCheckpoint(db, original, { step: 'late', state: {} })).rejects.toBeInstanceOf(
      JobLeaseLost,
    );
    const replacement = (await claimNextJob(db, 'same-worker', types))!;
    expect(replacement).toMatchObject({ id, ownerId: owner.ownerId, attempts: 2, ...progress });
    expect(replacement.claimToken).not.toBe(original.claimToken);
    await expect(finishJob(db, original, done)).rejects.toBeInstanceOf(JobLeaseLost);
    await expect(failJob(db, original, new JobFailure('late', true))).rejects.toBeInstanceOf(
      JobLeaseLost,
    );
    await finishJob(db, replacement, done);
    expect(await claimNextJob(db, 'third-worker', types)).toBeNull();
    expect(await getJobStatus(owner, id)).toMatchObject({
      status: 'succeeded',
      step: 'done',
      attempts: 2,
      waitToken: null,
    });
  },
);

queueTest(
  'requires the current owner confirmation for each pause and gives the resumed phase its retry budget',
  async ({ owner, db }) => {
    const id = await enqueueJob(owner, { ...input, maxAttempts: 1 });
    const first = (await claimNextJob(db, 'worker', types))!;
    await finishJob(db, first, pause);
    const waiting = (await getJobStatus(owner, id))!;
    expect(waiting).toMatchObject({
      status: 'awaiting_user',
      step: 'confirm',
      waitToken: expect.any(String),
    });
    expect(await claimNextJob(db, 'worker', types)).toBeNull();
    expect(await resumeJob({ ...owner, ownerId: randomUUID() }, id, waiting.waitToken!)).toBe(
      false,
    );
    expect(await resumeJob(owner, id, waiting.waitToken!)).toBe(true);
    expect(await resumeJob(owner, id, waiting.waitToken!)).toBe(false);
    const again = (await claimNextJob(db, 'worker', types))!;
    expect(again).toMatchObject({ attempts: 1, step: 'confirm', state: pause.state });
    await expect(saveCheckpoint(db, first, { step: 'old', state: {} })).rejects.toBeInstanceOf(
      JobLeaseLost,
    );
    await finishJob(db, again, pause);
    expect(await resumeJob(owner, id, waiting.waitToken!)).toBe(false);
    expect(await resumeJob(owner, id, again.claimToken)).toBe(true);
    const current = (await claimNextJob(db, 'worker', types))!;
    expect(await cancelJob(owner, id)).toBe(true);
    expect(await cancelJob(owner, id)).toBe(false);
    await expect(finishJob(db, current, done)).rejects.toBeInstanceOf(JobLeaseLost);
    expect(await getJobStatus(owner, id)).toMatchObject({ status: 'cancelled', waitToken: null });
  },
);

queueTest(
  'retries from the checkpoint with backoff and ends exhausted or non-retryable jobs',
  async ({ owner, db }) => {
    const id = await enqueueJob(owner, input);
    const handler: JobHandler = async ({ ctx, job, checkpoint }) => {
      expect(ctx.ownerId).toBe(owner.ownerId);
      for (const field of ['claimToken', 'lockedBy', 'ownerId'])
        expect(job).not.toHaveProperty(field);
      if (job.step === 'start') {
        await checkpoint({ step: 'next', state: { saved: true } });
        throw new Error('Private provider response');
      }
      expect(job.state).toEqual({ saved: true });
      throw new JobFailure('provider_busy', true);
    };
    const registry = new Map([[input.type, handler]]);
    for (const attempt of [1, 2, 3]) {
      expect(await runNextJob(db, 'worker', registry)).toBe(true);
      const status = (await getJobStatus(owner, id))!;
      expect(status).toMatchObject({
        step: 'next',
        attempts: attempt,
        status: attempt === 3 ? 'failed' : 'queued',
        lastError: attempt === 1 ? 'execution_error' : 'provider_busy',
      });
      if (attempt < 3) {
        expect(Math.round((status.runAfter.getTime() - status.updatedAt.getTime()) / 1000)).toBe(
          2 ** (attempt - 1),
        );
        await db
          .update(jobs)
          .set({ runAfter: new Date(0) })
          .where(eq(jobs.id, id));
      }
    }
    const secondId = await enqueueJob(owner, { ...input, idempotencyKey: 'permanent' });
    const permanent: JobHandler = async () => {
      throw new JobFailure('invalid_source', false);
    };
    await runNextJob(db, 'worker', new Map([[input.type, permanent]]));
    expect(await getJobStatus(owner, secondId)).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'invalid_source',
    });
    expect(await claimNextJob(db, 'worker', types)).toBeNull();
  },
);

queueTest(
  'reaps a worker that died on its last attempt and still claims the next eligible job',
  async ({ owner, db }) => {
    const first = await enqueueJob(owner, { ...input, maxAttempts: 1 });
    await claimNextJob(db, 'stopped', types);
    await expire(owner, first);
    const second = await enqueueJob(owner, { ...input, idempotencyKey: 'next' });
    expect((await claimNextJob(db, 'alive', types))?.id).toBe(second);
    expect(await getJobStatus(owner, first)).toMatchObject({
      status: 'failed',
      lastError: 'lease_expired',
      attempts: 1,
    });
  },
);

queueTest(
  'renews while a handler runs, rolls back a transactional checkpoint, and signals cancellation',
  { timeout: 15000 },
  async ({ owner, db }) => {
    const id = await enqueueJob(owner, input);
    const handler: JobHandler = async ({ job, ctx, signal, checkpoint }) => {
      await expect(
        ctx.db.transaction(async (tx) => {
          await checkpoint({ step: 'uncommitted', state: {} }, tx);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect((await getJobStatus(ctx, job.id))?.step).toBe('start');
      const readBeat = async () =>
        (
          await db.select({ time: jobs.heartbeatAt }).from(jobs).where(eq(jobs.id, id))
        )[0]!.time!.getTime();
      const before = await readBeat();
      await vi.waitFor(async () => expect(await readBeat()).toBeGreaterThan(before), {
        interval: 10,
        timeout: 2000,
      });
      await cancelJob(owner, job.id);
      await vi.waitFor(() => expect(signal.aborted).toBe(true), { interval: 10, timeout: 2000 });
      return done;
    };
    const completedHandler = vi.fn(handler);
    await runNextJob(db, 'worker', new Map([[input.type, completedHandler]]), 20);
    // Worker errors are normally recorded in the database. Assert the handler's own assertions as well.
    await expect(completedHandler.mock.results[0]!.value).resolves.toEqual(done);
    expect(await getJobStatus(owner, id)).toMatchObject({ status: 'cancelled' });
  },
);
