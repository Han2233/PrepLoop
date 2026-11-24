import { describe, expect, it } from 'vitest';
import {
  formatElapsed,
  lessonGenerationProgress,
  typicalDuration,
  type LessonGenerationSnapshot,
} from './lesson-generation';

const base: LessonGenerationSnapshot = {
  status: 'running',
  step: 'generating',
  hasPlan: false,
  usesPublicSources: true,
  hasSourceSelection: false,
  revisions: 0,
  checkedPractice: false,
};

const states = (s: Partial<LessonGenerationSnapshot>) =>
  lessonGenerationProgress({ ...base, ...s }).stages.map((stage) => `${stage.id}:${stage.state}`);

describe('lessonGenerationProgress', () => {
  it('shows the queue only while the job waits', () => {
    expect(states({ status: 'queued', step: 'start' })).toEqual([
      'queued:current',
      'plan:pending',
      'sources:pending',
      'writing:pending',
      'review:pending',
      'publish:pending',
    ]);
    expect(lessonGenerationProgress({ ...base, status: 'queued', step: 'auditing' }).activity).toBe(
      '刚才中断了，正在排队从中断处继续。',
    );
  });

  it('walks plan, source selection and writing from the saved checkpoint', () => {
    expect(states({})).toContain('plan:current');
    expect(states({ hasPlan: true })).toEqual([
      'plan:done',
      'sources:current',
      'writing:pending',
      'review:pending',
      'publish:pending',
    ]);
    expect(states({ hasPlan: true, hasSourceSelection: true })).toContain('writing:current');
    expect(states({ hasPlan: true, usesPublicSources: false })).toEqual([
      'plan:done',
      'writing:current',
      'review:pending',
      'publish:pending',
    ]);
  });

  it('keeps review and revision rounds in one stage so the list never moves backwards', () => {
    expect(lessonGenerationProgress({ ...base, step: 'auditing' }).activity).toBe(
      '另一位老师正在逐项核对路线要求有没有讲清。',
    );
    expect(lessonGenerationProgress({ ...base, step: 'revising', revisions: 1 }).activity).toBe(
      '正在按审课意见修改（第 2 轮，最多两轮）。',
    );
    expect(lessonGenerationProgress({ ...base, step: 'auditing', revisions: 2 }).activity).toBe(
      '修改完成，正在复审。',
    );
    expect(states({ step: 'revising' })).toContain('review:current');
  });

  it('lists the practice check only when it runs', () => {
    expect(states({ step: 'checking_practice' })).toContain('practice:current');
    expect(states({ step: 'publishing' })).not.toContain('practice:done');
    expect(states({ step: 'publishing', checkedPractice: true })).toEqual([
      'plan:done',
      'sources:done',
      'writing:done',
      'review:done',
      'practice:done',
      'publish:current',
    ]);
  });

  it('marks where a failed or cancelled job stopped', () => {
    const failed = lessonGenerationProgress({ ...base, status: 'failed', step: 'auditing' });
    expect(failed.stages.find((s) => s.id === 'review')?.state).toBe('stopped');
    expect(failed.activity).toBe('在“审课”这一步停了下来，已完成的步骤都已保存。');
    expect(states({ status: 'cancelled', step: 'review_failed' })).toContain('review:stopped');
  });

  it('finishes every stage once the lesson is saved', () => {
    const done = lessonGenerationProgress({ ...base, status: 'succeeded', step: 'saved' });
    expect(done.current).toBeNull();
    expect(done.stages.every((s) => s.state === 'done')).toBe(true);
  });
});

describe('typicalDuration', () => {
  it('uses the median of earlier successful runs', () => {
    expect(typicalDuration([])).toBeNull();
    expect(typicalDuration([5 * 60_000])).toEqual({ minutes: 5, samples: 1 });
    expect(typicalDuration([4 * 60_000, 20 * 60_000, 6 * 60_000])).toEqual({
      minutes: 6,
      samples: 3,
    });
    expect(typicalDuration([20_000, -5, Number.NaN])).toEqual({ minutes: 1, samples: 1 });
  });
});

describe('formatElapsed', () => {
  it('reads as minutes and seconds', () => {
    expect(formatElapsed(-1)).toBe('0 秒');
    expect(formatElapsed(42_400)).toBe('42 秒');
    expect(formatElapsed(125_000)).toBe('2 分 05 秒');
  });
});
