import { expect, it } from 'vitest';
import { formatDate, formatDateTime } from './date-format';

const now = new Date('2026-11-23T14:00:00Z');

it('writes dates in Hong Kong time with spaces and adds the year only for other years', () => {
  expect(formatDate(new Date('2026-11-23T01:30:00Z'), now)).toBe('11 月 23 日');
  // 23:30 UTC is already the next day in Hong Kong.
  expect(formatDate(new Date('2026-11-02T23:30:00Z'), now)).toBe('11 月 3 日');
  expect(formatDate(new Date('2025-12-31T15:59:00Z'), now)).toBe('2025 年 12 月 31 日');
  expect(formatDateTime(new Date('2026-11-23T01:05:00Z'), now)).toBe('11 月 23 日 09:05');
  expect(formatDateTime(new Date('2026-11-22T16:00:00Z'), now)).toBe('11 月 23 日 00:00');
});
