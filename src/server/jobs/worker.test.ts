import { expect, it, vi } from 'vitest';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { enqueueJob, getJobStatus } from '../services/jobs';
import type { JobOutcome } from './types';
import { planWorkerLanes, registerJobHandlers, runWorker, type JobHandler } from './worker';

const done: JobOutcome = { status: 'succeeded', step: 'done', state: {} };
const handler: JobHandler = async () => done;
const registry = registerJobHandlers([
  ['test.interview', handler],
  ['test.lesson', handler],
  ['test.review', handler],
]);

const laneTest = databaseTest.extend('accounts', async ({ db }) => {
  const rows = await db
    .insert(users)
    .values([
      { email: 'learner@example.test', displayName: 'Learner' },
      { email: 'candidate@example.test', displayName: 'Candidate' },
    ])
    .returning({ id: users.id });
  return rows.map(({ id }) => ({ db, ownerId: id }));
});

it('assigns every registered job type to exactly one lane', () => {
  const lanes = planWorkerLanes(registry, [
    { name: 'interactive', types: [' test.interview '], slots: 2 },
    { name: 'background', slots: 1 },
  ]);
  expect(lanes.map(({ name, slots, handlers }) => [name, slots, [...handlers.keys()]])).toEqual([
    ['interactive', 2, ['test.interview']],
    ['background', 1, ['test.lesson', 'test.review']],
  ]);
  const interactive = { name: 'interactive', types: ['test.interview'], slots: 1 };
  const background = { name: 'background', slots: 1 };
  expect(() =>
    planWorkerLanes(registry, [{ ...interactive, types: ['test.unknown'] }, background]),
  ).toThrow('unregistered job');
  expect(() =>
    planWorkerLanes(registry, [interactive, { ...interactive, name: 'other' }, background]),
  ).toThrow('two lanes');
  expect(() => planWorkerLanes(registry, [interactive])).toThrow('no worker lane');
  expect(() => planWorkerLanes(registry, [background, { ...background, name: 'b' }])).toThrow(
    'remaining job types',
  );
  expect(() => planWorkerLanes(registry, [interactive, { ...background, slots: 0 }])).toThrow(
    'at least one slot',
  );
  expect(() => planWorkerLanes(registry, [interactive, { ...background, slots: 1.5 }])).toThrow(
    'at least one slot',
  );
  expect(() =>
    planWorkerLanes(registry, [interactive, { ...background, name: 'interactive' }]),
  ).toThrow('unique names');
});

laneTest(
  'answers an interview step for one account while another account is still generating a lesson',
  async ({ accounts: [learner, candidate], db }) => {
    const lessonStarted = Promise.withResolvers<void>();
    const releaseLesson = Promise.withResolvers<void>();
    const owners: Record<string, string> = {};
    const handlers = registerJobHandlers([
      [
        'test.lesson',
        async ({ ctx }) => {
          owners.lesson = ctx.ownerId;
          lessonStarted.resolve();
          await releaseLesson.promise;
          return done;
        },
      ],
      [
        'test.interview',
        async ({ ctx }) => {
          owners.interview = ctx.ownerId;
          return done;
        },
      ],
    ]);
    // The lesson is older, so a single serial loop would run it first.
    const lessonId = await enqueueJob(learner!, {
      type: 'test.lesson',
      idempotencyKey: 'lesson',
      payload: {},
    });
    const stepId = await enqueueJob(candidate!, {
      type: 'test.interview',
      idempotencyKey: 'step',
      payload: {},
    });
    const shutdown = new AbortController();
    const worker = runWorker(db, handlers, shutdown.signal, [
      { name: 'interactive', types: ['test.interview'], slots: 1 },
      { name: 'background', slots: 1 },
    ]);
    try {
      await lessonStarted.promise;
      await vi.waitFor(async () =>
        expect(await getJobStatus(candidate!, stepId)).toMatchObject({ status: 'succeeded' }),
      );
      expect(await getJobStatus(learner!, lessonId)).toMatchObject({ status: 'running' });
      expect(owners).toEqual({ lesson: learner!.ownerId, interview: candidate!.ownerId });
    } finally {
      releaseLesson.resolve();
      shutdown.abort();
      await worker;
    }
    expect(await getJobStatus(learner!, lessonId)).toMatchObject({
      status: 'succeeded',
      attempts: 1,
    });
  },
);

laneTest(
  'runs long jobs side by side in a lane with several slots without claiming one twice',
  async ({ accounts: [learner, candidate], db }) => {
    const running = new Set<string>();
    const bothRunning = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const lesson = vi.fn<JobHandler>(async ({ job }) => {
      running.add(job.id);
      if (running.size === 2) bothRunning.resolve();
      await release.promise;
      return done;
    });
    const handlers = registerJobHandlers([['test.lesson', lesson]]);
    const ids = await Promise.all(
      [learner!, candidate!].map((owner) =>
        enqueueJob(owner, { type: 'test.lesson', idempotencyKey: 'lesson', payload: {} }),
      ),
    );
    const shutdown = new AbortController();
    const worker = runWorker(db, handlers, shutdown.signal, [{ name: 'background', slots: 2 }]);
    try {
      await bothRunning.promise;
    } finally {
      release.resolve();
      shutdown.abort();
      await worker;
    }
    expect(lesson).toHaveBeenCalledTimes(2);
    expect([...running].sort()).toEqual([...ids].sort());
    expect(await getJobStatus(candidate!, ids[1]!)).toMatchObject({ status: 'succeeded' });
  },
);
