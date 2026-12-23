import { expect, it } from 'vitest';
import { defaultInterviewSettings } from './interviews';
import { sessionCount, sessionOptionsSchema, sessionReserveCount } from './interview-session';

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

it('offers additional questions only in longer technical interviews', () => {
  expect(
    [undefined, 5, 15, 30, 45, 60].map((minutes) =>
      sessionReserveCount(sessionOptionsSchema.parse({ round: 'professional', minutes })),
    ),
  ).toEqual([0, 0, 0, 2, 3, 4]);
  expect(sessionReserveCount({ round: 'combined', minutes: 30 })).toBe(2);
  expect(sessionReserveCount({ round: 'manager', minutes: 60 })).toBe(0);
  expect(sessionReserveCount({ round: 'hr', minutes: 60 })).toBe(0);
});
