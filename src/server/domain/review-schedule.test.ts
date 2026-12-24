import { expect, test } from 'vitest';
import { scheduleReview, previewPriority } from './review-schedule';

test('review width is bounded per job and backs off on retries', () => {
  for (const [count, width] of [
    [0, 0],
    [1, 1],
    [3, 2],
    [4, 3],
    [6, 3],
    [7, 4],
    [60, 4],
  ] as const) {
    const items = Array.from({ length: count }, (_, i) => i + 1);
    expect(scheduleReview(items, 1, (n) => n).concurrency).toBe(width);
    expect(scheduleReview(items, 2, (n) => n).concurrency).toBe(Math.min(2, width));
    expect(scheduleReview(items, 3, (n) => n).concurrency).toBe(Math.min(1, width));
  }
});
test('keep the opening exchange in front, starting longer answers on additional workers', () => {
  const queue = [0, 50, 3, 100, 3, 24];
  const { items } = scheduleReview(queue, 1, (n) => n);
  expect(items).toEqual([50, 3, 100, 24, 3, 0]);
  expect(scheduleReview([88, 77, 1, 250, 110], 1, (n) => n).items).toEqual([88, 77, 250, 110, 1]);
  expect(queue).toEqual([0, 50, 3, 100, 3, 24]);
  expect(scheduleReview([2, 3, 1], 1, (n) => n).items).toEqual([2, 3, 1]);
  expect(scheduleReview([0, 0, 0, 0], 1, (n) => n).items).toEqual([0, 0, 0, 0]);
});
test('show a verified correction before missing context and praise', () => {
  expect(previewPriority('knowledge_gap')).toBeLessThan(previewPriority('missing_project_detail'));
  expect(previewPriority('unclear_expression')).toBeLessThan(
    previewPriority('insufficient_context'),
  );
  expect(previewPriority('insufficient_context')).toBeLessThan(previewPriority(null));
});

test('estimates work by historical median without pushing every material item first', () => {
  const keys = [50, 70, 25, 30, 80, 0, 200];
  const plan = (samples: number[]) =>
    scheduleReview(keys, 1, (n) => n, {
      schedule: 'history',
      hasMaterial: (n) => n === 25 || n === 200,
      history: [
        ...samples.map((durationMs) => ({ material: true, size: 25, durationMs })),
        ...[90, 85, 88].map((durationMs) => ({ material: false, size: 30, durationMs })),
      ],
    }).items;
  expect(plan([])).toEqual([50, 70, 200, 80, 30, 25, 0]);
  expect(plan([1, 1_000])).toEqual(plan([]));
  expect(plan([1, 1, 1_000])).toEqual(plan([]));
  expect(plan([600, 650, 605])).toEqual([50, 70, 200, 25, 80, 30, 0]);
});

test('extra review work requires explicit idle capacity, never on retry', () => {
  const items = Array.from({ length: 16 }, (_, i) => i + 1);
  const width = (attempt: number, spareSlots?: number) =>
    scheduleReview(items, attempt, (n) => n, {
      schedule: 'spare',
      spareSlots,
      hasMaterial: () => false,
    }).concurrency;
  expect(width(1)).toBe(4);
  expect(width(1, 20)).toBe(6);
  expect(width(1, -1)).toBe(4);
  expect(width(2, 1)).toBe(2);
  expect(width(3, 2)).toBe(1);
});
