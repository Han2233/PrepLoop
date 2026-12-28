import { describe, expect, it } from 'vitest';
import {
  interviewTrapSchema,
  lessonV2MetaSchema,
  speakBackDrillSchema,
  speakBackGradeSchema,
} from './lesson-v2';

const validTrap = {
  trapQuestion: '上线前数据量还不大，为什么不先跳过方案评审？',
  weakAnswer: '因为流程要求必须评审，所以我们都走了一遍。',
  strongAnswer: '先按影响面分层：低风险改动异步留痕，高风险变更在评审中锁死回滚条件与观测指标。',
  why: '面试官想看的是风险分级与权衡，而不是机械遵守流程。',
};

const validDrill = {
  prompt: '用 60 秒向面试官说明你是如何在一次关键交付中平衡进度与质量的。',
  keySignals: ['明确约束与优先级', '给出可验证的权衡标准', '说明上线后的验证结果'],
  sampleStrongAnswer:
    '当时核心约束是两周内必须上线主链路。我先拆分了必须首日达标的底线指标和可灰度迭代的增强项，用监控阈值锁定回滚线，最终按期交付且核心转化未波动。',
};

describe('lesson-v2 schemas', () => {
  it('validates canonical v2 metadata for interactive and drill_card lessons', () => {
    const interactive = {
      version: 2 as const,
      format: 'interactive' as const,
      pitch60s: '先界定核心目标与约束，再用取舍标准说明为什么选当前方案。',
      interviewTraps: [validTrap],
      speakBackDrill: validDrill,
    };
    expect(lessonV2MetaSchema.safeParse(interactive).success).toBe(true);
    expect(lessonV2MetaSchema.safeParse({ ...interactive, format: 'drill_card' }).success).toBe(
      true,
    );
  });

  it('rejects unsupported version, format, empty traps, and out-of-range keySignals', () => {
    expect(
      lessonV2MetaSchema.safeParse({
        version: 1,
        format: 'interactive',
        pitch60s: '口述框架',
        interviewTraps: [validTrap],
        speakBackDrill: validDrill,
      }).success,
    ).toBe(false);

    expect(
      lessonV2MetaSchema.safeParse({
        version: 2,
        format: 'video',
        pitch60s: '口述框架',
        interviewTraps: [validTrap],
        speakBackDrill: validDrill,
      }).success,
    ).toBe(false);

    expect(
      lessonV2MetaSchema.safeParse({
        version: 2,
        format: 'drill_card',
        pitch60s: '口述框架',
        interviewTraps: [],
        speakBackDrill: validDrill,
      }).success,
    ).toBe(false);

    expect(
      speakBackDrillSchema.safeParse({ ...validDrill, keySignals: ['只有一条'] }).success,
    ).toBe(false);

    expect(interviewTrapSchema.safeParse({ ...validTrap, why: '' }).success).toBe(false);
  });

  it('validates speak-back grading payloads', () => {
    expect(
      speakBackGradeSchema.safeParse({
        hitSignals: ['明确约束与优先级'],
        missedSignals: ['说明上线后的验证结果'],
        polishTip: '补上一句上线后的量化观察结果，会让闭环更完整。',
      }).success,
    ).toBe(true);

    expect(
      speakBackGradeSchema.safeParse({
        hitSignals: [],
        missedSignals: [],
        polishTip: '',
      }).success,
    ).toBe(false);
  });
});
