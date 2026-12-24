import { expect, it } from 'vitest';
import { jobs, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { reviewDispatch, reviewSamples, trackItem } from './review-timing';
import { reviewJobType } from './reviews';

const mode = { provider: 'fake', model: 'mock' };
const sample = {
  ...trackItem(1, 24, true, 0).item,
  boundaryMs: 3,
  draftMs: 8,
  verificationMs: 5,
  citationsMs: 9,
  writeMs: 24,
  elapsedMs: 50,
};

it('uses whole successful local call spans only, without restarts, queue or write time', () => {
  const timing = {
    ...mode,
    items: [sample, { ...sample, resumed: ['draft'] }, { ...sample, elapsedMs: 0 }],
  };
  expect(reviewSamples(timing, mode)).toEqual([{ size: 24, material: true, durationMs: 25 }]);
  expect(reviewSamples(timing, { ...mode, model: 'changed' })).toEqual([]);
  expect(reviewSamples(timing, { ...mode, provider: 'changed' })).toEqual([]);
  expect(reviewSamples({ ...mode, items: [{ ...sample, draftMs: -1 }] }, mode)).toEqual([]);
  expect(reviewSamples({}, mode)).toEqual([]);
});

databaseTest(
  'reads timing samples only for matching completed review jobs owned by this user',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values([
        { displayName: 'Primary', email: 'primary@local.test' },
        { displayName: 'Guest', email: 'guest@local.test' },
      ])
      .returning();
    const row = {
      ownerId: owner!.id,
      type: reviewJobType,
      status: 'succeeded' as const,
      payload: {},
      state: { reviewTiming: { ...mode, items: [sample] } },
    };
    await db.insert(jobs).values([
      { ...row, idempotencyKey: 'ok' },
      { ...row, idempotencyKey: 'other', ownerId: other!.id },
      { ...row, idempotencyKey: 'unrelated', type: 'lesson.generate' },
      { ...row, idempotencyKey: 'failed', status: 'failed' },
      { ...row, idempotencyKey: 'old', state: {} },
      {
        ...row,
        idempotencyKey: 'unknown',
        state: { reviewTiming: { ...mode, items: ['unexpected'] } },
      },
    ]);
    const ctx = { db, ownerId: owner!.id };
    expect(await reviewDispatch(ctx, { schedule: 'history' }, mode, 7)).toEqual({
      schedule: 'history',
      history: [{ size: 24, material: true, durationMs: 25 }],
    });
    expect(await reviewDispatch(ctx, { schedule: 'length' }, mode, 7)).toEqual({
      schedule: 'length',
    });
    expect(await reviewDispatch(ctx, { schedule: 'history' }, mode, 2)).toEqual({
      schedule: 'history',
    });
  },
);
