import { expect, it } from 'vitest';
import { lessonClock } from './lesson-timing';
it('tracks active wait separately from parallel work, retries, and time away', () => {
  let tick = 5;
  const timer = lessonClock(undefined, () => tick);
  timer.record({
    purpose: 'lesson.audit',
    latencyMs: 50,
    status: 'failed',
    errorCode: 'invalid_schema',
  });
  timer.record({ purpose: 'lesson.audit', latencyMs: 60, status: 'succeeded', errorCode: null });
  timer.record({ purpose: 'lesson.generate', latencyMs: 40, status: 'succeeded', errorCode: null });
  tick = 125;
  const saved = timer.snapshot(true);
  expect(saved).toMatchObject({
    activeMs: 120,
    previewMs: 120,
    auditMs: 60,
    invalidMs: 50,
    authorMs: 40,
    attempts: 3,
  });
  tick = 50000;
  const resumed = lessonClock(saved, () => tick);
  tick += 45;
  resumed.record({ purpose: 'lesson.patch', latencyMs: 42, status: 'succeeded', errorCode: null });
  expect(resumed.snapshot(true)).toMatchObject({
    activeMs: 165,
    previewMs: 120,
    repairMs: 42,
    attempts: 4,
  });
  expect(saved.repairMs).toEqual(0);
});

it('separates truncation and provider timeout from unrelated transport failures and cancellation', () => {
  const timer = lessonClock(undefined, () => 0);
  timer.record({ purpose: 'lesson.audit', latencyMs: 5, status: 'failed', errorCode: 'truncated' });
  timer.record({
    purpose: 'lesson.audit',
    latencyMs: 6,
    status: 'failed',
    errorCode: 'provider_error',
    providerErrorType: 'timeout',
  });
  timer.record({
    purpose: 'lesson.audit',
    latencyMs: 7,
    status: 'failed',
    errorCode: 'provider_error',
    providerErrorType: 'connection',
  });
  timer.record({
    purpose: 'lesson.audit',
    latencyMs: 8,
    status: 'cancelled',
    errorCode: 'cancelled',
  });
  expect(timer.snapshot()).toMatchObject({
    truncations: 1,
    providerTimeouts: 1,
    invalidMs: 5,
    interruptedMs: 21,
  });
});

it('stops before repeating an expensive assessment that cannot fit this lease', () => {
  let now = 0;
  const timer = lessonClock(undefined, () => now);
  timer.record({
    purpose: 'lesson.audit',
    status: 'succeeded',
    errorCode: null,
    latencyMs: 112000,
  });
  now = 337000;
  expect(timer.canStart('lesson.audit')).toBe(false);
  expect(timer.canStart('lesson.patch')).toBe(true);
  const resumed = lessonClock(timer.snapshot(), () => now);
  expect(resumed.canStart('lesson.audit')).toBe(true);
  now += 339000;
  expect(resumed.canStart('lesson.audit')).toBe(false);
});
