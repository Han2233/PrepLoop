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
  it('does not ask for a decision based on figures hidden in the route exercise', () => {
    const check = mainQuestionSchema({
      ...materials,
      practice: {
        approach: 'baseline',
        recentQuestions: [],
        selectedPersonalTopic: false,
        routeExercise: '上月东区完成率为72%，西区为60%。决定优先去哪里调研。',
      },
    });
    const ask = (question: string) => check.safeParse({ ...draft, question }).success;
    expect(ask('根据两地的完成率数据，你会优先去哪个地区？')).toBe(false);
    expect(ask('根据两地的完成率数据，东区72%、西区60%，你会优先去哪？')).toBe(true);
    expect(ask('你会收集哪些数据来判断优先级？')).toBe(true);
  });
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
    expect(result.promptRef).toMatch(/^interview\.question\.adaptive@4#/);
  });
  it('requests a new main question if a generated route question is overly long or asks multiple explicit questions', async () => {
    const input = {
      ...materials,
      practice: {
        approach: 'baseline' as const,
        recentQuestions: [],
        selectedPersonalTopic: false,
      },
    };
    const rejected = [
      '场景'.repeat(100) + '。你会先核对哪一项？',
      '你会先检查哪个环节？你又会怎样向同事解释？',
    ];
    for (const question of rejected) {
      expect(mainQuestionSchema(input).safeParse({ ...draft, question }).success).toBe(false);
    }
    const valid = {
      ...draft,
      question: '一份已经发布的报表晚了一天补录数据。你会先核对哪个时间点？',
    };
    const llm = new FakeLLM({
      'interview.question': [{ ...draft, question: rejected[0] }, valid].map((body) => ({
        content: JSON.stringify(body),
      })),
    });
    const transport = vi.spyOn(llm, 'complete');
    const { generateStructured } = createModelAdapter(llm, 'fake');
    const result = await askMainQuestion(
      input,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      generateStructured,
    );
    expect(result).toMatchObject({
      output: valid,
      attempt: 2,
      promptRef: expect.stringMatching(/^interview\.question\.adaptive\.retry@4\.2#/),
    });
    expect(transport).toHaveBeenCalledTimes(2);
    const retry = transport.mock.calls[1]?.[0];
    expect(retry?.system).toContain('question：只问一项');
    expect(retry?.system).not.toContain(rejected[0]);
    expect(retry?.messages).toEqual(transport.mock.calls[0]?.[0].messages);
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
      { ...follow, answerQuote: '行数', question: '怎样 取数?' },
      { ...follow, answerQuote: '行数', question: '看哪些数据？怎么汇报？' },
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
      promptRef: expect.stringMatching(/^interview\.question\.retry@2\.2#/),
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
  it('retries truncated follow-up output once and keeps the exact answers in user data', async () => {
    const answer = '做法是先问用户“确认了吗？”再提交申请。';
    const input = { ...materials, history: [{ ...materials.history[0]!, answer }] };
    const next = { decision: 'next_question', rationale: '已经给出决定。', targetCriterionIds: [] };
    const fake = new FakeLLM({
      'interview.follow_up': [
        { content: 'private-truncated-answer', finishReason: 'length' },
        { content: JSON.stringify(next) },
      ],
    });
    const transport = vi.spyOn(fake, 'complete');
    const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
    const { generateStructured } = createModelAdapter(fake, 'fake');
    const result = await decideFollowUp(input, ctx, undefined, generateStructured);
    expect(result.output).toEqual(next);
    expect(result.promptRef).toMatch(/^interview\.follow_up\.retry@3\.2#/);
    expect(transport).toHaveBeenCalledTimes(2);
    const retry = transport.mock.calls[1]?.[0];
    expect(retry?.system).toContain('上次输出截断');
    expect(retry?.system).not.toMatch(/确认了吗|private-truncated-answer/);
    const offline = createModelAdapter(new FakeLLM(), 'fake');
    const decision = await decideFollowUp(input, ctx, undefined, offline.generateStructured);
    expect(decision.output).toMatchObject({ decision: 'follow_up', answerQuote: answer });
    expect(decision.attempt).toBe(1);
  });
});
