import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { auditSections, draftOutline, expandSection } from './sections';

const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
const input = {
  goal: '招聘演出统筹。提前核对场地容量。',
  resume: '协助登记座位。',
  jd: '',
};
const spec = {
  title: '演出前准备',
  duties: ['核对场地容量'],
  jdQuote: '提前核对场地容量。',
  resumeQuote: '管理整个演出。',
  priority: 'core',
} as const;
const outline = {
  title: '演出统筹面试',
  roleName: '演出统筹',
  summary: '先练演出前准备。',
  resumeExcerpt: '演出统筹。',
  jdExcerpt: input.goal,
  sections: [spec, { ...spec, title: '结束后核对', duties: ['核对归还物资'] }],
};

it('anchors an excerpt and clears a fabricated quote without discarding the outline', async () => {
  const fake = new FakeLLM({
    'planner.outline': [
      { content: JSON.stringify({ ...outline, starter: { exercise: '你负责过整场演出吗？' } }) },
    ],
  });
  const result = await draftOutline(
    input,
    ctx,
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(result.output).toMatchObject({
    jdExcerpt: input.goal,
    resumeExcerpt: null,
    starter: null,
    sections: [{ ...spec, resumeQuote: null }, { title: '结束后核对' }],
  });
});

it('generates only the selected block and can report no audit gaps', async () => {
  const generate = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const { output } = await draftOutline(input, ctx, undefined, generate);
  const args = { ...input, ...output, existing: [] };
  const block = await expandSection({ ...args, index: 1 }, ctx, undefined, generate);
  expect(block.output.topics.map(({ duty }) => duty)).toEqual(output.sections[1]?.duties);
  const report = await auditSections(
    { ...args, existing: block.output.topics },
    ctx,
    undefined,
    generate,
  );
  expect(report.output).toEqual({ gaps: [], uncertain: [] });
});

it('keeps the same outline when a valid-looking starter asserts applicant history', async () => {
  const fake = new FakeLLM({
    'planner.outline': [
      {
        content: JSON.stringify({
          ...outline,
          starter: {
            title: '核对场地容量',
            duty: '核对场地容量',
            exercise: '你曾主持整场演出，当时怎样核对场地容量？',
            criteria: ['说明人数限制', '核对开放区域'],
            knowledge: '场地容量取决于实际开放区域。',
          },
        }),
      },
    ],
  });
  const result = await draftOutline(
    input,
    ctx,
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(result.output.starter).toBeNull();
  expect(result.output.sections).toHaveLength(2);
});

it('retries a block that assumes applicant history and accepts a single distinct decision', async () => {
  const draft = {
    title: '确认可用座位',
    duty: '核对场地容量',
    exercise: '假设活动只开放东区座位，你会用哪份记录确认能接待的人数？',
    criteria: ['确认实际开放区域', '指出可核对的人数限制'],
    knowledge: '可用座位会随开放区域改变。',
  };
  const fake = new FakeLLM({
    'planner.expand_section': [
      { content: JSON.stringify({ topics: [{ ...draft, knowledge: '你曾经管理整场演出。' }] }) },
      { content: JSON.stringify({ topics: [draft] }) },
    ],
  });
  const generate = createModelAdapter(fake, 'fake').generateStructured;
  const { output } = await draftOutline(input, ctx, undefined, generate);
  const result = await expandSection(
    {
      ...input,
      ...output,
      sections: [{ ...spec, duties: [...spec.duties] }],
      existing: [],
      index: 0,
    },
    ctx,
    undefined,
    generate,
  );
  expect(result.attempt).toBe(2);
  expect(result.output.topics).toEqual([draft]);
});

it('builds a concise offline title without mid-word chops for long goals', async () => {
  const generate = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const longGoal = '我下周面试后端开发实习，想练一次订单超时和 MySQL 事务隔离级别的问题。';
  const { output } = await draftOutline(
    { goal: longGoal, resume: '', jd: '' },
    ctx,
    undefined,
    generate,
  );
  expect(output.title.length).toBeLessThanOrEqual(18);
  expect(output.title).not.toContain('MySQL 事');
  expect(output.title).toBe('我下周面试后端开发实习面试准备');
});
