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
