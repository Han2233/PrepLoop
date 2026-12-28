import { expect, it } from 'vitest';
import { defaultInterviewSettings } from './interviews';
import {
  defaultInterviewPressure,
  interviewPressureSchema,
  pressureLabels,
  resolveInterviewPressure,
  roundLabels,
  sessionCount,
  sessionLabel,
  sessionOptionsSchema,
  sessionReserveCount,
} from './interview-session';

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

it('validates the round, pressure, and time choices at the action boundary', () => {
  expect(sessionOptionsSchema.safeParse({ round: 'invalid', minutes: 30 }).success).toBe(false);
  expect(sessionOptionsSchema.safeParse({ round: 'hr', minutes: 31 }).success).toBe(false);
  expect(
    sessionOptionsSchema.safeParse({ round: 'professional', minutes: 15, areaId: 'practice1' })
      .success,
  ).toBe(true);
  expect(
    sessionOptionsSchema.safeParse({
      round: 'project_deep_dive',
      minutes: 30,
      pressure: 'grilling',
    }).success,
  ).toBe(true);
  expect(interviewPressureSchema.safeParse('extreme').success).toBe(false);
  expect(roundLabels.project_deep_dive).toBe('简历项目深挖');
  expect(pressureLabels).toEqual({
    supportive: '温和引导',
    standard: '标准大厂',
    grilling: '压力深挖',
  });
  expect(resolveInterviewPressure(undefined)).toBe(defaultInterviewPressure);
  expect(resolveInterviewPressure({ pressure: 'grilling' })).toBe('grilling');
  expect(sessionLabel({ round: 'project_deep_dive', minutes: 30, pressure: 'grilling' })).toBe(
    '简历项目深挖 · 30 分钟 · 压力深挖',
  );
  expect(sessionLabel({ round: 'combined', minutes: 15, pressure: 'standard' })).toBe(
    '综合面 · 15 分钟',
  );
});

it('offers additional questions only in longer technical interviews', () => {
  expect(
    [undefined, 5, 15, 30, 45, 60].map((minutes) =>
      sessionReserveCount(sessionOptionsSchema.parse({ round: 'professional', minutes })),
    ),
  ).toEqual([0, 0, 0, 2, 3, 4]);
  expect(sessionReserveCount({ round: 'combined', minutes: 30 })).toBe(2);
  expect(sessionReserveCount({ round: 'project_deep_dive', minutes: 60 })).toBe(0);
  expect(sessionReserveCount({ round: 'manager', minutes: 60 })).toBe(0);
  expect(sessionReserveCount({ round: 'hr', minutes: 60 })).toBe(0);
});
