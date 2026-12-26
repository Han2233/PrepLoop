import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { jobs, users } from '../db/schema';
import { claimNextJob } from '../jobs/queue';
import { interviewJobType } from './interviews';
import { enqueueJob } from './jobs';
import { queueWait, workerLanes } from './job-lanes';
import { previewJobType } from './interview-preview';

databaseTest('places a queued job in its own lane without revealing other jobs', async ({ db }) => {
  const [mine, theirs] = await db
    .insert(users)
    .values(['mine', 'theirs'].map((n) => ({ displayName: n, email: n + '@example.test' })))
    .returning({ ownerId: users.id });
  const ctx = { db, ...mine! },
    other = { db, ...theirs! };
  const job = (owner: typeof ctx, type: string, key: string) =>
    enqueueJob(owner, { type, idempotencyKey: key, payload: {} });
  const busy = await job(other, 'lesson.generate', 'busy');
  expect((await claimNextJob(db, 'test', ['lesson.generate']))?.id).toBe(busy);
  const preview = await job(ctx, previewJobType, 'ahead');
  expect(await queueWait(ctx, preview)).toBeNull();
  expect(workerLanes.find((lane) => lane.types?.includes(previewJobType))).toMatchObject({
    slots: 2,
    types: [previewJobType],
  });
  const earlier = await job(other, 'review.generate', 'earlier');
  await job(ctx, interviewJobType, 'asking');
  const review = await job(ctx, 'review.generate', 'mine');
  const later = await job(other, 'lesson.generate', 'later');
  // The scheduler claims by run time, then id; give the neighbours distinct run times.
  for (const [id, shift] of [
    [earlier, '-1 second'],
    [later, '1 second'],
  ] as const)
    await db
      .update(jobs)
      .set({ runAfter: sql`${jobs.runAfter} + ${shift}::interval` })
      .where(eq(jobs.id, id));
  expect(await queueWait(ctx, review)).toEqual({
    lane: 'background',
    slots: 2,
    running: 1,
    ahead: 1,
    retryInSeconds: 0,
    waitedSeconds: expect.any(Number),
  });
  const asking = (await db.select().from(jobs).where(eq(jobs.type, interviewJobType)))[0]!.id;
  expect(await queueWait(ctx, asking)).toMatchObject({ lane: 'interactive', running: 0, ahead: 0 });
  // Another account's job, a running job and an invalid id say nothing.
  expect(await queueWait(other, review)).toBeNull();
  expect(await queueWait(other, busy)).toBeNull();
  expect(await queueWait(ctx, 'not-a-job')).toBeNull();
  await db
    .update(jobs)
    .set({ runAfter: sql`statement_timestamp() + interval '30 seconds'` })
    .where(eq(jobs.id, review));
  expect((await queueWait(ctx, review))?.retryInSeconds).toBeGreaterThan(25);
});

databaseTest(
  'idle slots yield to due foreground jobs and enforce their cap across workers',
  async ({ db }) => {
    const [user] = await db
      .insert(users)
      .values({ displayName: 'Test', email: 'idle@example.test' })
      .returning();
    const ctx = { db, ownerId: user!.id };
    const add = (type: string, idempotencyKey: string) =>
      enqueueJob(ctx, { type, idempotencyKey, payload: {} });
    for (const [type, limit] of [
      ['lesson.prepare', 1],
      ['review.advance', 2],
    ] as const) {
      const lane = workerLanes.find((l) => l.types?.includes(type))!;
      expect(lane.slots).toBe(limit);
      const claim = () => claimNextJob(db, crypto.randomUUID(), [type], lane.policy);
      for (let i = 0; i <= limit; i++) {
        const id = await add(type, String(i));
        expect(await queueWait(ctx, id)).toBeNull();
      }
      const front = await add(interviewJobType, type);
      expect(await claim()).toBeNull();
      const active = await claimNextJob(db, 'active', [interviewJobType]);
      expect(active?.id).toBe(front);
      expect(await claim()).toBeNull();
      await db
        .update(jobs)
        .set({ status: 'cancelled', lockedBy: null, heartbeatAt: null, claimToken: null })
        .where(eq(jobs.id, front));
      for (let i = 0; i < limit; i++) expect(await claim()).not.toBeNull();
      expect(await claim()).toBeNull();
    }
  },
);
