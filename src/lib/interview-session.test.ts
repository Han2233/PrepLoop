import { expect, it } from 'vitest';
import { defaultInterviewSettings } from './interviews';
import { sessionCount, sessionOptionsSchema } from './interview-session';

it('maps the time choices to a main-question target and keeps saved settings for custom sessions', () => {
  expect(
    [5, 15, 30, 45, 60].map((minutes) =>
      sessionCount(
        sessionOptionsSchema.parse({ round: 'combined', minutes }),
        defaultInterviewSettings,
      ),
    ),
  ).toEqual([1, 3, 6, 9, 12]);
  expect(sessionCount({ round: 'manager' }, { mainQuestionCount: 10, maxFollowUps: 0 })).toBe(10);
});

it('validates the round and time choices at the action boundary', () => {
  expect(sessionOptionsSchema.safeParse({ round: 'invalid', minutes: 30 }).success).toBe(false);
  expect(sessionOptionsSchema.safeParse({ round: 'hr', minutes: 31 }).success).toBe(false);
  expect(
    sessionOptionsSchema.safeParse({ round: 'professional', minutes: 15, areaId: 'practice1' })
      .success,
  ).toBe(true);
});
