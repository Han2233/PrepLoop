import { expect, it } from 'vitest';
import { interviewSettingsFormSchema } from './interviews';

it.each([
  ['1', '0', true],
  ['10', '5', true],
  ['11', '2', false],
  ['0', '2', false],
  ['2', '6', false],
  ['2', '-1', false],
  ['1.5', '0', false],
  ['3', '', false],
  ['2', null, false],
])('validates submitted interview settings %s / %s', (mainQuestionCount, maxFollowUps, valid) => {
  expect(interviewSettingsFormSchema.safeParse({ mainQuestionCount, maxFollowUps }).success).toBe(
    valid,
  );
});
