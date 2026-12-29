import { describe, expect, it, vi } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { resolveClosingQuestion } from './closing';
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
  targetCriterionIds: ['criterion'],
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
    expect(result.promptRef).toMatch(/^interview\.question\.adaptive@5#/);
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
      '场景'.repeat(140) + '。你会先核对哪一项？',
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
      promptRef: expect.stringMatching(/^interview\.question\.adaptive\.retry@5\.2#/),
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
    expect(result.promptRef).toMatch(/^interview\.follow_up\.retry@4\.2#/);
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

it('rejects unsupported personal assertions and recycled numerical cases in a session', () => {
  const current = mainQuestionSchema({
    ...materials,
    session: { round: 'professional', angle: 'experience' },
    practice: {
      approach: 'baseline',
      selectedPersonalTopic: false,
      recentQuestions: ['排练室容纳 38 人，登记 49 人，时长 90 分钟，如何安排？'],
    },
  });
  const accepts = (question: string) => current.safeParse({ ...draft, question }).success;
  expect(accepts('你提到组织过一场排练，当时是怎么安排的？')).toBe(false);
  expect(accepts('假如排练室容纳38人，登记49人，时长90分钟，你怎么办？')).toBe(false);
  expect(accepts('如果场地容纳38人、其中有一人需要协助，你会怎么安排？')).toBe(true);
  expect(accepts('你会先询问谁，然后怎么交付，又如何统计结果？')).toBe(false);
  expect(accepts('经费只够选一项活动，你会保留哪项，并给出执行计划？')).toBe(false);
  expect(accepts('假如只能保留一个项目，你会选择哪一个？')).toBe(true);
  expect(accepts('如果参与者同时来自三个班，你会怎么安排场地？')).toBe(true);
});

it('allows realistic scale and constraint figures in a session follow-up probe', () => {
  const checked = followUpSchema({
    ...materials,
    session: { round: 'manager', angle: 'ownership' },
  });
  expect(
    checked.safeParse({
      ...follow,
      question: '如果流量涨到 10 倍 QPS 或预算砍半 50%，你会先改哪一层？',
    }).success,
  ).toBe(true);
  expect(
    checked.safeParse({ ...follow, question: '假如表膨胀到 10000 万行数据，分开读写还够吗？' })
      .success,
  ).toBe(true);
  expect(checked.safeParse(follow).success).toBe(true);
});

it('makes alternatives from the private material intelligible in the new question', () => {
  const check = mainQuestionSchema({
    ...materials,
    session: { round: 'combined', angle: 'tradeoff' },
    practice: {
      approach: 'apply',
      recentQuestions: [],
      selectedPersonalTopic: false,
      routeExercise: '路线甲需要两天，路线乙需要三天但可沿途检查。你会选哪条？',
    },
  });
  const accepts = (question: string) => check.safeParse({ ...draft, question }).success;
  expect(accepts('比较甲、乙两个选项前，你要核实哪件事？')).toBe(false);
  expect(accepts('甲用两天，乙用三天但能沿途检查。你会选哪条路线？')).toBe(true);
  expect(accepts('比较两条耗时不同的路线前，你会先核实什么？')).toBe(true);
  const design = mainQuestionSchema({
    ...materials,
    session: { round: 'professional', angle: 'practice' },
    practice: {
      approach: 'baseline',
      selectedPersonalTopic: false,
      recentQuestions: [],
      routeExercise: '你的 UI/UX 交付里会保留什么？',
    },
  });
  expect(design.safeParse({ ...draft, question: '怎样衡量一次 UI/UX 改动的效果？' }).success).toBe(
    true,
  );
  expect(accepts('三项记录请分别分类，并各给出处理步骤。')).toBe(false);
});

it('keeps a question after a skipped answer independent of that missing reply', () => {
  const check = mainQuestionSchema({
    ...materials,
    session: { round: 'combined', angle: 'scenario' },
    history: [...materials.history, { ...materials.history[0]!, answer: null }],
  });
  expect(
    check.safeParse({
      ...draft,
      question: '你刚才说已经核对了结果，哪条记录能确认呢？',
      basis: { source: 'answer', quote: materials.history[0]!.answer },
    }).success,
  ).toBe(false);
  expect(
    check.safeParse({
      ...draft,
      question: '假如交接后少了一条记录，你会先查哪里？',
    }).success,
  ).toBe(true);
});

it('asks for one answer when two clauses sound like separate assignments', () => {
  const check = mainQuestionSchema({
    ...materials,
    session: { round: 'professional', angle: 'practice' },
  });
  const ok = (question: string) => check.safeParse({ ...draft, question }).success;
  expect(ok('当时的主题是什么，你是怎么选择场地的？')).toBe(false);
  expect(ok('你会优先查哪一侧、依据什么取舍？')).toBe(false);
  expect(ok('你会先检查哪条记录并说明如何验证问题已经修复？')).toBe(false);
  expect(ok('换班时你会交给同事哪份清单，并让他按什么顺序联系供应商？')).toBe(false);
  expect(ok('交接时，你会提供哪个编号、圈定哪段时间？')).toBe(false);
  expect(ok('你会怎样记录并验证这批样品的来源？')).toBe(true);
  expect(ok('你会先查哪些记录，再判断这是否需要重做？')).toBe(true);
  expect(ok('这份安排里，哪一处还看不出谁负责、谁协助？')).toBe(true);
  expect(ok('如果时间不够，你会先核实哪些订单？')).toBe(true);
  const decide = followUpSchema({
    ...materials,
    session: { round: 'combined', angle: 'practice' },
  });
  const next = { decision: 'next_question', rationale: '已有依据', targetCriterionIds: [] };
  expect(decide.safeParse({ ...next, continuationQuote: '分开读写' }).success).toBe(true);
  expect(decide.safeParse({ ...next, continuationQuote: '我亲自处理' }).success).toBe(false);
});

it('keeps a retry within the spoken answer, even when the first probe tries two tasks', async () => {
  const input: InterviewMaterials = {
    ...materials,
    session: { round: 'combined', angle: 'practice' },
    criteria: [],
  };
  const fake = new FakeLLM({
    'interview.follow_up': [
      {
        content: JSON.stringify({
          ...follow,
          targetCriterionIds: [],
          question: '你当时负责哪一步？怎么跟同事确认的？',
        }),
      },
      {
        content: JSON.stringify({
          decision: 'next_question',
          rationale: '分工已清楚。',
          targetCriterionIds: [],
        }),
      },
    ],
  });
  const call = vi.spyOn(fake, 'complete');
  const result = await decideFollowUp(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(result.output.decision).toBe('next_question');
  expect(call.mock.calls[1]?.[0].system).toContain('不要生成下一题');
  expect(call.mock.calls[1]?.[0].system).not.toContain('换一个考查同一能力的小场景');
});
it('can demonstrate the materials workflow offline without a fixed industry', async () => {
  const input: InterviewMaterials = {
    ...materials,
    focus: '跟进场地布置',
    materialOpportunity: true,
    session: { round: 'combined', angle: 'practice' },
  };
  const { output } = await askMainQuestion(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  expect(output.material).toContain(input.focus);
  expect(output.question).not.toContain(output.material);
  expect(
    mainQuestionSchema({ ...input, materialOpportunity: false }).safeParse({
      ...draft,
      question: '看这份记录，哪项还没确认？',
    }).success,
  ).toBe(false);
});

it('allows different work using the same counts but prevents replaying the same question with new counts', () => {
  const checked = mainQuestionSchema({
    ...materials,
    session: { round: 'professional', angle: 'tradeoff' },
    practice: {
      approach: 'apply',
      recentQuestions: ['展厅有2个出口、3名志愿者和4批观众，你会先把志愿者安排在哪？'],
      selectedPersonalTopic: false,
    },
  });
  const ok = (question: string) => checked.safeParse({ ...draft, question }).success;
  expect(ok('餐厅有2台炉灶、3份配菜和4口锅，你会先做哪道菜？')).toBe(true);
  expect(ok('展厅有5个出口、6名志愿者和7批观众，你会先把志愿者安排在哪？')).toBe(false);
  expect(ok('还是同一个展厅，2个出口够用吗？')).toBe(false);
  expect(ok('那7份投诉里，哪类需要先处理？')).toBe(false);
  expect(ok('假设一个小展厅只有两个出口，安排人流前你会先确认什么？')).toBe(true);
});

it('allows natural two-beat follow-ups while blocking multi-question prompts and unsupported threshold guesses', () => {
  const checked = followUpSchema({
    ...materials,
    session: { round: 'manager', angle: 'ownership' },
  });
  const ok = (question: string) => checked.safeParse({ ...follow, question }).success;
  expect(ok('你会先查哪一项，又根据什么来定方向？')).toBe(true);
  expect(ok('如果流量涨到 10 倍，你会先改哪一层，并说明怎么验证？')).toBe(true);
  expect(ok('你会先查哪一项？又根据什么来定方向？')).toBe(true);
  expect(ok('你会先查哪一项？又根据什么定方向？最后怎么验证结果？')).toBe(false);
  expect(ok('具体的门槛你会定在多少？')).toBe(false);
  expect(ok('你会先核对哪一项？')).toBe(true);
});

it('respects a candidate who explicitly asks to skip the current question', () => {
  const checked = followUpSchema({
    ...materials,
    history: [{ ...materials.history[0]!, answer: '这题我不方便回答。' }],
    session: { round: 'manager', angle: 'ownership' },
  });
  expect(
    checked.safeParse({ ...follow, answerQuote: '不方便回答', question: '哪部分方便跟我讲？' })
      .success,
  ).toBe(false);
  expect(
    checked.safeParse({
      decision: 'next_question',
      rationale: '换个话题。',
      targetCriterionIds: [],
    }).success,
  ).toBe(true);
});

it('keeps the closing quote, simulated reply, and coaching while dropping an unstated schedule suggestion', async () => {
  const suggestion = '培训那周，学员能跟督导一起实践吗？';
  const payload = {
    quoteIndex: 0,
    reply: '岗位描述里提到新员工会接受督导培训，具体安排会在入职前同步。',
    simulated: false,
    coaching: '资深信号点评：关注入职培养机制很务实，可进一步追问试用期里程碑。',
    suggestion,
  };
  const fake = createModelAdapter(
    new FakeLLM({
      'interview.closing': [{ content: JSON.stringify(payload) }],
    }),
    'fake',
  );
  const result = await resolveClosingQuestion(
    '入职会有培训吗？',
    ['新员工接受督导培训。'],
    0,
    { evalRunId: 'unit', recordCall: vi.fn() },
    new AbortController().signal,
    fake.generateStructured,
  );
  expect(result.output).toEqual({ ...payload, suggestion: null });

  const reversed = createModelAdapter(
    new FakeLLM({
      'interview.closing': [
        {
          content: JSON.stringify({
            ...payload,
            suggestion: '你在过去项目里最典型的一次稳定性优化是怎么定位瓶颈的？',
          }),
        },
      ],
    }),
    'fake',
  );
  const checkedReversed = await resolveClosingQuestion(
    '团队接下来半年的优先级怎么排？',
    ['新员工接受督导培训。'],
    0,
    { evalRunId: 'unit', recordCall: vi.fn() },
    new AbortController().signal,
    reversed.generateStructured,
  );
  expect(checkedReversed.output.suggestion).toBeNull();
});

it('preserves the original standard or dimension in a follow-up', () => {
  const scope = (question: string, answer: string) =>
    followUpSchema({
      ...materials,
      history: [{ ...materials.history[0]!, question, answer }],
      session: { round: 'professional', angle: 'diagnosis' },
    });
  const current = scope('你怎么核对引用的条款仍然有效？', '我会先找到最新的通知。');
  const ok = (question: string) =>
    current.safeParse({ ...follow, answerQuote: '最新的通知', question }).success;
  expect(ok('你一般从哪里确认它是最新版本？')).toBe(false);
  expect(ok('最新通知还没生效时，你会用哪份？')).toBe(true);
  expect(ok('你会先查哪条生效信息？')).toBe(true);
  const diagnose = scope('现在这条流转记录停住了，你会先查哪个环节？', '我先查记录。');
  const diagnostic = (question: string) =>
    diagnose.safeParse({ ...follow, answerQuote: '我先查记录', question }).success;
  expect(diagnostic('你会先看哪一段时间的记录？')).toBe(false);
  expect(diagnostic('你会先去查哪个环节的记录？')).toBe(true);
});

it('checks references to past events inside a question against the current conversation', () => {
  const base: InterviewMaterials = {
    ...materials,
    history: [],
    session: { round: 'professional', angle: 'tradeoff' },
  };
  const question = '如果运力紧张，和那批退货一起排，你会先安排哪项？';
  const current = mainQuestionSchema(base);
  expect(current.safeParse({ ...draft, question }).success).toBe(false);
  expect(
    current.safeParse({ ...draft, question: '这批退货有 4 件破损，你会先核对什么？' }).success,
  ).toBe(true);
  const ungrounded = { ...draft, question: '这批退货交接时，你会交给下一班哪个编号？' };
  expect(current.safeParse(ungrounded).success).toBe(false);
  const inContext = mainQuestionSchema({
    ...base,
    history: [
      {
        mainIndex: 0,
        followUpIndex: 0,
        question: '今天有一批退货等着入库。你第一步做什么？',
        answer: '先按到货时段登记。',
      },
    ],
  });
  expect(inContext.safeParse({ ...draft, question }).success).toBe(true);
  expect(inContext.safeParse(ungrounded).success).toBe(true);
});

it('requires visible figures when referring to a pair of amounts', () => {
  const base: InterviewMaterials = {
    ...materials,
    history: [],
    session: { round: 'professional', angle: 'tradeoff' },
  };
  const current = mainQuestionSchema(base);
  const question = '如果对方坚持要今天答复，你会怎么核对这两个金额？';
  expect(current.safeParse({ ...draft, question }).success).toBe(false);
  expect(
    current.safeParse({ ...draft, question: '报价单写540元，确认单写570元。' + question }).success,
  ).toBe(true);
  const last = mainQuestionSchema({
    ...base,
    history: [
      {
        mainIndex: 0,
        followUpIndex: 0,
        question: '两份报价有何不同？',
        answer: '其中一份是五百元，另一份是六百元。',
      },
    ],
  });
  expect(last.safeParse({ ...draft, question }).success).toBe(true);
});

it('checks visible material separately before seeing the first answer', async () => {
  const input: InterviewMaterials = {
    ...materials,
    session: { round: 'professional', angle: 'practice' },
    visibleMaterial: '供应单上写的是预计送达周三。',
  };
  const check = {
    usable: true,
    supported: '目前只看到预计送达时间。',
    unconfirmed: '不能确认实际送达时间。',
  };
  const fake = new FakeLLM({
    'interview.check_material': [{ content: JSON.stringify(check) }],
  });
  const call = vi.spyOn(fake, 'complete');
  await decideFollowUp(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(call.mock.calls.map(([request]) => request.purpose)).toEqual([
    'interview.check_material',
    'interview.follow_up',
  ]);
  expect(JSON.parse(call.mock.calls[0]![0].messages[0]!.content)).toEqual({
    question: input.history[0]!.question,
    material: input.visibleMaterial,
  });
  expect(JSON.parse(call.mock.calls[1]![0].messages[0]!.content)).toMatchObject({
    materialCheck: check,
  });
});

it('rejects an unexplained cross-case reference with a decimal', () => {
  const check = mainQuestionSchema({
    ...materials,
    history: [],
    session: { round: 'professional', angle: 'practice' },
  });
  expect(
    check.safeParse({
      ...draft,
      question: '还是那件0.45的例外审批，你会先核对哪份材料？',
    }).success,
  ).toBe(false);
});

it('rejects a newly drafted material question with inconsistent records before publication', async () => {
  const input: InterviewMaterials = {
    ...materials,
    session: { round: 'professional', angle: 'practice' },
    criteria: [],
    materialOpportunity: true,
  };
  const fake = new FakeLLM({
    'interview.question': [
      {
        content: JSON.stringify({
          ...draft,
          targetCriterionIds: [],
          question: '看这份记录，哪张申请单已经收到确认？',
          material: '申请单 A1：待确认。\n确认回执的关联单号：B1。',
        }),
      },
    ],
    'interview.check_material': [
      {
        content: JSON.stringify({
          usable: false,
          supported: '两份记录使用不同的编号。',
          unconfirmed: '无法确定回执是否对应待确认的申请单。',
        }),
      },
    ],
  });
  const generate = createModelAdapter(fake, 'fake').generateStructured;
  await expect(
    askMainQuestion(input, { evalRunId: 'unit', recordCall: vi.fn() }, undefined, generate),
  ).rejects.toMatchObject({ code: 'invalid_schema' });
});

it.each([false, true])(
  'keeps proceeding when material checking is unavailable or skipped (%s)',
  async (skip) => {
    const answer = skip ? '这道题我想跳过。' : materials.history[0]!.answer;
    const input: InterviewMaterials = {
      ...materials,
      history: [{ ...materials.history[0]!, answer }],
      session: { round: 'professional', angle: 'practice' },
      visibleMaterial: '台账记录为待确认。',
      criteria: [],
    };
    const next = { decision: 'next_question', rationale: '继续下一道。', targetCriterionIds: [] };
    const fake = new FakeLLM({
      'interview.check_material': [{ fail: true }],
      'interview.follow_up': [{ content: JSON.stringify(next) }],
    });
    const call = vi.spyOn(fake, 'complete');
    const result = await decideFollowUp(
      input,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    expect(result.output).toEqual(next);
    expect(call.mock.calls.some(([r]) => r.purpose === 'interview.check_material')).toBe(!skip);
  },
);

it('requires an explicit goal and two distinct actions before probing how a solution can fail', () => {
  const main = '怎么让交接在下班前完成？';
  const answer = '我会先将清单发给接手人，再通知组长把工单关掉。';
  const input: InterviewMaterials = {
    ...materials,
    session: { round: 'professional', angle: 'scenario' },
    history: [{ mainIndex: 0, followUpIndex: 0, question: main, answer }],
    criteria: [],
  };
  const check = followUpSchema(input, true);
  const suggestion = {
    decision: 'follow_up',
    question: '如果发了清单后对方还没接手，关工单前怎么确认交接已完成？',
    answerQuote: '把工单关掉',
    targetCriterionIds: [],
    rationale: '核对关工单之前的交接确认。',
  };
  const probeReason = {
    kind: 'failure_between_steps',
    goalQuote: '让交接在下班前完成',
    firstStepQuote: '将清单发给接手人',
    secondStepQuote: '把工单关掉',
  };
  expect(check.safeParse(suggestion).success).toBe(false);
  expect(check.safeParse({ ...suggestion, probeReason }).success).toBe(true);
  expect(
    check.safeParse({
      ...suggestion,
      probeReason: { ...probeReason, goalQuote: '解决排班异常' },
    }).success,
  ).toBe(false);
  expect(
    check.safeParse({
      ...suggestion,
      probeReason: { ...probeReason, secondStepQuote: '发给接手人' },
    }).success,
  ).toBe(false);
  const second = followUpSchema(
    {
      ...input,
      history: [...input.history, { ...input.history[0]!, followUpIndex: 1 }],
    },
    true,
  );
  expect(second.safeParse({ ...suggestion, probeReason }).success).toBe(true);
});

it('only extends a concrete first answer within its professional scope', () => {
  const context: InterviewMaterials = {
    ...materials,
    depth: { format: 'experience' },
    session: { round: 'professional', angle: 'practice' },
  };
  const output = {
    ...follow,
    question: '如果读写分开后无法保证数据新鲜度，你会怎么检查？',
    probeReason: { kind: 'extension', anchorQuote: '分开读写' },
  };
  const valid = (m: InterviewMaterials) => followUpSchema(m, true).safeParse(output).success;
  expect(valid(context)).toBe(true);
  expect(valid({ ...context, depth: { format: 'scenario' } })).toBe(true);
  expect(valid({ ...context, depth: { format: 'task' } })).toBe(true);
  expect(valid({ ...context, session: { round: 'manager', angle: 'practice' } })).toBe(false);
  expect(valid({ ...context, history: [{ ...materials.history[0]!, followUpIndex: 1 }] })).toBe(
    true,
  );
  expect(
    valid({
      ...context,
      depth: undefined,
      session: { round: 'project_deep_dive', angle: 'tradeoff' },
      history: [{ ...materials.history[0]!, followUpIndex: 3 }],
    }),
  ).toBe(true);
  const answer = (text: string, pressure: InterviewMaterials['pressure'] = 'standard') => ({
    ...context,
    pressure,
    history: [{ ...materials.history[0]!, answer: text }],
  });
  expect(valid(answer('后面的测试数据记不清。我确定当时是分开读写。'))).toBe(true);
  expect(valid(answer('我确定当时是分开读写，但测试数据记不清。'))).toBe(true);
  expect(valid(answer('分开读写我没测过，但我确定维护过报表。', 'standard'))).toBe(true);
  expect(valid(answer('分开读写我没测过。', 'grilling'))).toBe(true);
  expect(valid(answer('分开读写我没测过，但我确定维护过报表。', 'supportive'))).toBe(false);
  expect(valid(answer('分开读写我没测过。', 'supportive'))).toBe(false);
  for (const refusal of [
    '我想跳过这道题。',
    '这题我不方便回答。',
    '我不想答这个问题。',
    '我确定分开读写，还是下一题吧。',
  ]) {
    const check = followUpSchema(answer(refusal + '我确定是分开读写。'), true);
    expect(check.safeParse(output).success).toBe(false);
    expect(
      check.safeParse({
        ...output,
        probeReason: { kind: 'missing_answer', requestedQuote: '怎样取数' },
      }).success,
    ).toBe(false);
  }
  expect(
    followUpSchema(answer('我确定当时是分开读写。具体同步方式记不清。'), true).safeParse({
      ...output,
      question: '你当时的同步方式具体是什么？',
    }).success,
  ).toBe(false);
  expect(
    followUpSchema(answer('我确定是分开读写。具体同步方式记不清。'), true).safeParse({
      ...output,
      answerQuote: '具体同步方式记不清',
    }).success,
  ).toBe(false);
  expect(
    valid({
      ...context,
      pressure: 'supportive',
      history: [{ ...materials.history[0]!, answer: '分开读写我没测过。' }],
    }),
  ).toBe(false);
  expect(
    followUpSchema(context, true).safeParse({
      ...output,
      probeReason: { kind: 'extension', anchorQuote: '没有说过的话' },
    }).success,
  ).toBe(false);
});

it('injects pressure persona, grilling stage, archetype focus, and scratchpad dry-run guidance into prompts', async () => {
  const input: InterviewMaterials = {
    ...materials,
    pressure: 'grilling',
    grillingStage: {
      stage: 3,
      name: '线上翻车与异常兜底',
      focus: '探测真实故障与异常回滚机制',
    },
    archetype: {
      archetype: 'product_ops',
      label: '产品与运营',
      pressureFocusHints: ['核心指标拆解与异常波动归因'],
    },
    session: { round: 'project_deep_dive', angle: 'outcome' },
    history: [
      {
        mainIndex: 0,
        followUpIndex: 0,
        question: '这个增长活动你是怎么拆解指标的？',
        answer:
          '我负责漏斗分析。\n\n[工作台草稿 · 指标树 / PRD]\n1: 曝光 -> 点击\n2: 点击 -> 领券 -> 下单',
      },
    ],
  };
  const fake = new FakeLLM();
  const spy = vi.spyOn(fake, 'complete');
  await decideFollowUp(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  const call = spy.mock.calls[0]![0];
  const userContent = call.messages[0]!.content;
  expect(call.system).toContain('interviewerGuidance');
  expect(userContent).toContain('压力深挖');
  expect(userContent).toContain('线上翻车与异常兜底');
  expect(userContent).toContain('产品与运营');
  expect(userContent).toContain('[工作台草稿]');
  expect(userContent).toContain('dry-run');
});
it('keeps shift logistics out of ordinary technical questions and probes', () => {
  const context: InterviewMaterials = {
    ...materials,
    depth: { format: 'foundation' },
    session: { round: 'professional', angle: 'practice' },
  };
  const question = '你们值班交接时要记录什么？';
  expect(mainQuestionSchema(context).safeParse({ ...draft, question }).success).toBe(false);
  expect(followUpSchema(context).safeParse({ ...follow, question }).success).toBe(false);
  expect(
    mainQuestionSchema({ ...context, depth: { format: 'scenario', allowHandoff: true } }).safeParse(
      { ...draft, question },
    ).success,
  ).toBe(true);
});

it('keeps the input of a hands-on question visible, including placeholders', () => {
  const exercise = '给定 SELECT * FROM p WHERE team=? AND age>? ORDER BY age，请设计索引。';
  const context: InterviewMaterials = {
    ...materials,
    depth: { format: 'task' },
    materialOpportunity: true,
    session: { round: 'professional', angle: 'practice' },
    practice: {
      approach: 'baseline',
      recentQuestions: [],
      routeExercise: exercise,
      selectedPersonalTopic: false,
    },
  };
  const check = mainQuestionSchema(context);
  expect(
    check.safeParse({ ...draft, question: '要为这条查询建索引，你会按什么顺序排？' }).success,
  ).toBe(false);
  expect(
    check.safeParse({
      ...draft,
      question: '看这份材料，你会按什么顺序建索引？',
      material: '查询语句\nSELECT * FROM p WHERE team=? AND age>? ORDER BY age',
    }).success,
  ).toBe(true);
  const other = {
    ...context,
    practice: {
      ...context.practice!,
      routeExercise: '一组曝光和点击数据，分别给出了两种不同的展示方式，请根据表计算。',
    },
  };
  expect(
    mainQuestionSchema(other).safeParse({ ...draft, question: '这张表里的转化率是多少？' }).success,
  ).toBe(false);
});

it('can assemble a valid hands-on prompt with source code in the task', async () => {
  const routeExercise = '给定 SELECT * FROM p WHERE team=? AND age>? ORDER BY age，请设计索引。';
  const { output } = await askMainQuestion(
    {
      ...materials,
      depth: { format: 'task' },
      materialOpportunity: true,
      session: { round: 'professional', angle: 'practice' },
      practice: {
        approach: 'baseline',
        recentQuestions: [],
        routeExercise,
        selectedPersonalTopic: false,
      },
    },
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  expect(output.material).toContain('team=?');
});

it('uses the first check for the exact published material instead of auditing it again', async () => {
  const check = { usable: true, supported: '单据列出了承诺日期。', unconfirmed: '没有签收记录。' };
  const question = '看这份记录，你能确认送达了吗？';
  const material = '供应单：预计周三送达。';
  const input: InterviewMaterials = {
    ...materials,
    session: { round: 'professional', angle: 'practice' },
    history: [],
    materialOpportunity: true,
  };
  const fake = new FakeLLM({
    'interview.question': [{ content: JSON.stringify({ ...draft, question, material }) }],
    'interview.check_material': [{ content: JSON.stringify(check) }],
  });
  const seen = vi.spyOn(fake, 'complete');
  const generate = createModelAdapter(fake, 'fake').generateStructured;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const published = await askMainQuestion(input, ctx, undefined, generate);
  expect(published.materialCheck).toEqual(check);
  await decideFollowUp(
    {
      ...input,
      visibleMaterial: material,
      history: [{ question, mainIndex: 0, followUpIndex: 0, answer: '我目前还不能确认。' }],
    },
    ctx,
    undefined,
    generate,
    published.materialCheck,
  );
  expect(seen.mock.calls.filter(([r]) => r.purpose === 'interview.check_material')).toHaveLength(1);
  expect(JSON.parse(seen.mock.calls.at(-1)![0].messages[0]!.content)).toMatchObject({
    materialCheck: check,
  });
});

it('records optional spoken deliverables without turning a single focus into unrelated targets', () => {
  const visible = mainQuestionSchema({
    ...materials,
    session: { round: 'professional', angle: 'practice' },
    practice: {
      approach: 'baseline',
      recentQuestions: [],
      selectedPersonalTopic: false,
      routeExercise: '比较两种策略的优劣',
    },
    otherCriteria: [{ criterionId: 'limit', description: '指出代价' }],
  });
  const oral = {
    ...draft,
    question: '导出报表时，分批读取的好处和代价分别有哪些？',
    spokenTargets: [
      { criterionId: 'criterion', questionQuote: '分批读取的好处' },
      { criterionId: 'limit', questionQuote: '代价分别有哪些' },
    ],
  };
  expect(visible.safeParse(oral).success).toBe(true);
  expect(visible.safeParse({ ...oral, spokenTargets: undefined }).success).toBe(true);
  for (const extra of [
    { criterionId: 'limit', questionQuote: '另一种策略' },
    { criterionId: 'missing', questionQuote: '代价' },
    { criterionId: 'criterion', questionQuote: '代价' },
    { criterionId: 'limit', questionQuote: '？' },
  ])
    expect(
      visible.safeParse({ ...oral, spokenTargets: [oral.spokenTargets[0], extra] }).success,
    ).toBe(false);
  expect(visible.safeParse({ ...oral, openQuestion: true, targetCriterionIds: [] }).success).toBe(
    false,
  );
  expect(schema.safeParse(oral).success).toBe(false);
});

it('allows grilling follow-ups up to 340 chars, fuzzy extension quotes, natural hypotheticals, and original-question missing_answer', () => {
  const deepDiveContext: InterviewMaterials = {
    ...materials,
    pressure: 'grilling',
    session: { round: 'project_deep_dive', angle: 'ownership' },
    history: [
      {
        mainIndex: 0,
        followUpIndex: 0,
        question: '知光平台的三级缓存里，哪些是你本人主导实现的，哪些是团队已有方案？',
        answer: '我做了三级缓存和单飞锁，测试环境只有单实例，多实例压测我没测过。',
      },
      {
        mainIndex: 0,
        followUpIndex: 1,
        question: '你在本地 Caffeine 上设置了 5 分钟 TTL，多实例下怎么控制脏读？',
        answer: '单机单飞锁当时是 ConcurrentHashMap 实现的，并发翻倍这块确实没测过。',
      },
    ],
  };
  const check = followUpSchema(deepDiveContext, true);
  // 1) Natural hypothetical phrasing + fuzzy punctuation match between answerQuote and anchorQuote
  expect(
    check.safeParse({
      decision: 'follow_up',
      question:
        '你刚才提到单机单飞锁是用 ConcurrentHashMap 实现的。多实例部署且流量翻十倍时，你会如何改造这套缓存失效和防击穿兜底方案？',
      answerQuote: '单机单飞锁当时是 ConcurrentHashMap 实现的',
      probeReason: { kind: 'extension', anchorQuote: '单机单飞锁当时是ConcurrentHashMap实现的' },
      targetCriterionIds: ['criterion'],
      rationale: 'Pivot from untested single-instance lock to 10x multi-instance design.',
    }).success,
  ).toBe(true);
  // 2) Grilling follow-up between 261 and 340 characters is accepted
  const longGrillingQuestion =
    '你第 2 行本地缓存注明没有跨节点广播失效，第 4 行单飞锁只用了单机内存锁，第 6 行删 Redis 也没有失败重试队列。' +
    '在多实例部署且热点文章刚被编辑完的第 1 秒，如果读请求落到另一台实例并且删 Redis 恰好超时失败，你这套架构下旧值最长会持续多久，你会如何改造来兜底？' +
    '同时针对单机单飞锁在多实例场景下的回源并发放大问题，以及删缓存失败后异步重试队列出现消息堆积、重复投递与乱序消费时的幂等边界，请结合你刚才的草稿给出具体的改造步骤、容量评估方式、回滚预案和线上监控止损策略，并说明你为什么这样权衡而不是直接采用强一致方案。';
  expect(Array.from(longGrillingQuestion).length).toBeGreaterThan(260);
  expect(Array.from(longGrillingQuestion).length).toBeLessThanOrEqual(340);
  expect(
    check.safeParse({
      decision: 'follow_up',
      question: longGrillingQuestion,
      answerQuote: '单机单飞锁当时是 ConcurrentHashMap 实现的',
      probeReason: { kind: 'extension', anchorQuote: '单机单飞锁当时是 ConcurrentHashMap 实现的' },
      targetCriterionIds: ['criterion'],
      rationale: 'Inspect multi-line scratchpad failure mode under grilling mode.',
    }).success,
  ).toBe(true);
  // 3) missing_answer can reference the Turn 0 original question
  expect(
    check.safeParse({
      decision: 'follow_up',
      question: '刚才第一题里关于你本人主导与团队已有方案的分工边界，你能具体拆一下吗？',
      answerQuote: '单机单飞锁当时是 ConcurrentHashMap 实现的',
      probeReason: { kind: 'missing_answer', requestedQuote: '哪些是团队已有方案' },
      targetCriterionIds: ['criterion'],
      rationale: 'Candidate still omitted team vs personal boundary from Turn 0.',
    }).success,
  ).toBe(true);
});
