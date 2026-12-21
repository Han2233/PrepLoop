import { expect, it } from 'vitest';
import { answerTimeLeft } from './interview-time';

it('counts from publication only while a question is waiting', () => {
  const published = '2026-12-21T10:00:00Z';
  const now = Date.parse('2026-12-21T10:01:05Z');
  expect(answerTimeLeft(120_000, published, now)).toBe(55_000);
  expect(answerTimeLeft(120_000, undefined, now)).toBe(120_000);
  expect(answerTimeLeft(60_000, published, now)).toBe(0);
  expect(answerTimeLeft(120_000, published, now - 120_000)).toBe(120_000);
});
