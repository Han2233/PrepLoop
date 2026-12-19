import { expect, it } from 'vitest';
import { defaultInterviewSettings as settings, interviewPreview } from '@/lib/interviews';
import { todayPlan } from './today-plan';

it('offers short practice, study, and a full mock without sending a learner back to a finished lesson', () => {
  expect(todayPlan(5, false, settings).action).toBe('quick');
  expect(todayPlan(15, false, settings).action).toBe('learn');
  expect(todayPlan(15, true, settings).action).toBe('quick');
  expect(todayPlan(30, false, settings).action).toBe('mock');
  expect(todayPlan(30, false, { mainQuestionCount: 10, maxFollowUps: 5 }).action).not.toBe('mock');
});
it('shows the question budget before starting, including the no-follow-up case', () => {
  expect(interviewPreview(settings)).toContain('3 道主问题 · 每题最多追问 2 次 · 约 9–15 分钟');
  expect(interviewPreview({ mainQuestionCount: 1, maxFollowUps: 0 })).toBe(
    '1 道主问题 · 不追问 · 约 3 分钟',
  );
});

it('starts with the lesson, then moves to the same question after remediation', () => {
  expect(todayPlan(15, false, settings).path).toEqual(['看短课', '答一题', '看复盘']);
  expect(todayPlan(5, false, settings).path).toEqual(['1 道主问题', '答完看复盘']);
  expect(todayPlan(15, true, settings, true).action).toBe('retake');
  expect(todayPlan(30, true, { mainQuestionCount: 10, maxFollowUps: 5 }, true).action).toBe(
    'retake',
  );
});
