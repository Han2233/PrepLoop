import { describe, expect, it, vi } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { askMainQuestion, decideFollowUp } from './index';
import { followUpSchema, mainQuestionSchema, type InterviewMaterials } from './schema';

const materials: InterviewMaterials = {
  roleName: '岗位',
  focus: '数据访问',
  round: { number: 1, total: 2 },
  documents: { resume: '我维护了报表。', job_description: '要求熟悉缓存。' },
  history: [{ mainIndex: 0, followUpIndex: 0, question: '怎样取数？', answer: '我会分开读写。' }],
  criteria: [{ criterionId: 'criterion', description: '说明选择理由' }],
  templates: [{ questionTemplateId: 'example', prompt: '如何验证查询？' }],
  rules: [],
};
const draft = {
  question: '假设一份统计报表需要实时更新，你如何读取最新数据？',
  basis: null,
  questionTemplateId: null,
  targetCriterionIds: [],
};
const follow = {
  decision: 'follow_up',
  question: '为什么选择分开读写？',
  answerQuote: '分开读写',
  rationale: '了解理由。',
  targetCriterionIds: ['criterion'],
};
const schema = mainQuestionSchema(materials);
describe('interviewer grounding', () => {
  it('uses earlier questions to reject trivial repetitions while keeping the original prompt for old sessions', async () => {
    const practice = {
      ...materials,
      practice: {
        approach: 'different_judgment' as const,
        recentQuestions: ['如何验证查询?'],
        selectedPersonalTopic: false,
      },
    };
    expect(
      mainQuestionSchema(practice).safeParse({ ...draft, question: '如何 验证查询？' }).success,
    ).toBe(false);
    expect(schema.safeParse({ ...draft, question: '如何验证查询？' }).success).toBe(true);
    const transport = new FakeLLM();
    const adapter = createModelAdapter(transport, 'fake');
    const result = await askMainQuestion(
      practice,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      adapter.generateStructured,
    );
    expect(result.output.question).not.toBe('如何验证查询？');
    expect(result.promptRef).toMatch(/^interview\.question\.adaptive@2#/);
  });
  it('admits a new topic with no template, literal template reuse, and real candidate sources', () => {
    for (const valid of [
      draft,
      { ...draft, questionTemplateId: 'example', question: '如何验证查询？' },
      { ...draft, basis: { source: 'resume', quote: '维护了报表' } },
      { ...draft, basis: { source: 'answer', quote: '我会分开读写' } },
    ])
      expect(schema.safeParse(valid).success).toBe(true);
  });
  it.each([
    { basis: { source: 'resume', quote: '要求熟悉缓存' } },
    { basis: { source: 'answer', quote: '怎样取数' } },
    { basis: { source: 'answer', quote: '负责集群迁移' } },
    { questionTemplateId: 'example' },
    { questionTemplateId: 'foreign' },
    { targetCriterionIds: ['foreign'] },
    { targetCriterionIds: ['criterion', 'criterion'] },
    { question: ' ' },
    { ownerId: 'untrusted' },
  ])('rejects ungrounded or malformed main question %#', (patch) => {
    expect(schema.safeParse({ ...draft, ...patch }).success).toBe(false);
  });
  it('requires follow-ups to quote the latest answer, use permitted criteria and ask a new question', () => {
    const input = {
      ...materials,
      history: [
        ...materials.history,
        { mainIndex: 0, followUpIndex: 1, question: '如何核对？', answer: '我只核对行数。' },
      ],
    };
    const decision = followUpSchema(input);
    for (const invalid of [
      follow,
      { ...follow, answerQuote: '如何核对' },
      { ...follow, answerQuote: '行数', question: '怎样取数？' },
      { ...follow, answerQuote: '行数', targetCriterionIds: ['other'] },
      { decision: 'completed', rationale: '结束。', targetCriterionIds: [] },
    ])
      expect(decision.safeParse(invalid).success).toBe(false);
    expect(
      decision.safeParse({
        ...follow,
        answerQuote: '行数',
        question: '你会怎样检查行数相同但数据不同的情况？',
      }).success,
    ).toBe(true);
  });
  it('sends personal material only as user data and retries a fabricated reference', async () => {
    const llm = new FakeLLM({
      'interview.question': [
        {
          content: JSON.stringify({ ...draft, basis: { source: 'resume', quote: '管理十人团队' } }),
        },
        { content: JSON.stringify(draft) },
      ],
    });
    const spy = vi.spyOn(llm, 'complete');
    const generate = createModelAdapter(llm, 'fake').generateStructured;
    const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
    const result = await askMainQuestion(materials, ctx, undefined, generate);
    expect(result).toMatchObject({
      output: draft,
      attempt: 2,
      promptRef: expect.stringMatching(/^interview\.question@2#/),
    });
    const [request] = spy.mock.calls[0]!;
    expect(request.system).not.toContain(materials.documents.resume);
    expect(JSON.parse(request.messages[0]!.content)).toEqual(materials);
    expect(ctx.recordCall.mock.calls.map(([v]) => v.status)).toEqual(['failed', 'succeeded']);
    const decision = await decideFollowUp(materials, ctx, undefined, generate);
    expect(decision.output).toMatchObject({
      decision: 'follow_up',
      answerQuote: materials.history[0]!.answer,
    });
  });
});
