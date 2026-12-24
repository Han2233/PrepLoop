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
