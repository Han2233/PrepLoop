import { expect, it } from 'vitest';
import {
  formatAnswerWithScratchpad,
  interviewScratchpadSchema,
  interviewSettingsFormSchema,
  parseScratchpadFromAnswer,
} from './interviews';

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

it('formats and parses line-numbered scratchpad blocks across all universal modes', () => {
  const parsed = interviewScratchpadSchema.parse({
    mode: 'prd_metrics',
    content: '北极星指标：次日留存\n核心护栏：投诉率 < 0.5%',
  });
  const combined = formatAnswerWithScratchpad('我先拆解指标树。', parsed);
  expect(combined).toBe(
    '我先拆解指标树。\n\n[工作台草稿 · 指标树 / PRD]\n1: 北极星指标：次日留存\n2: 核心护栏：投诉率 < 0.5%',
  );
  expect(parseScratchpadFromAnswer(combined)).toEqual({
    answerText: '我先拆解指标树。',
    scratchpad: {
      mode: 'prd_metrics',
      label: '指标树 / PRD',
      content: '北极星指标：次日留存\n核心护栏：投诉率 < 0.5%',
      lines: ['北极星指标：次日留存', '核心护栏：投诉率 < 0.5%'],
    },
  });
  expect(formatAnswerWithScratchpad('只交口头回答。', { mode: 'code_sql', content: '   ' })).toBe(
    '只交口头回答。',
  );
  expect(
    formatAnswerWithScratchpad('', {
      mode: 'arch_flow',
      content: '客户端 -> 网关\n网关 -> 服务',
    }),
  ).toBe('[工作台草稿 · 流程 / 架构]\n1: 客户端 -> 网关\n2: 网关 -> 服务');
  expect(parseScratchpadFromAnswer('普通回答，没有草稿。')).toEqual({
    answerText: '普通回答，没有草稿。',
    scratchpad: null,
  });
});
