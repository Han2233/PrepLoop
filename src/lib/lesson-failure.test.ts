import { expect, it } from 'vitest';
import { lessonFailureCopy, lessonFailureKind } from './lesson-failure';

it('separates quality review from service interruptions', () => {
  expect(lessonFailureKind('lesson_quality_review')).toBe('quality');
  expect(lessonFailureKind('lesson_inputs_changed')).toBe('inputs_changed');
  expect(lessonFailureKind('lesson_source_missing')).toBe('source_missing');
  for (const code of [
    'lesson_provider_error',
    'lesson_truncated',
    'lesson_invalid_schema',
    'execution_error',
    'lease_expired',
    'deepseek_balance',
    null,
  ])
    expect(lessonFailureKind(code)).toBe('service');
  expect(lessonFailureCopy.quality.action).toBe('重新生成');
  expect(lessonFailureCopy.service.action).toBe('继续生成');
});

it('describes a new six-minute window when continuing from the latest saved point', () => {
  expect(lessonFailureKind('lesson_timeout')).toBe('timeout');
  expect(lessonFailureCopy.timeout.action).toBe('继续生成');
  expect(lessonFailureCopy.timeout.reason).toContain('6 分钟');
  expect(lessonFailureCopy.timeout.reason).toContain('上次保存');
  expect(lessonFailureCopy.timeout.reason).toContain('重新');
  expect(lessonFailureCopy.service.reason).not.toContain('都已保存');
});
