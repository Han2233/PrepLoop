import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { practiceFeedback, tutorReply } from './classroom';
import type { streamChat } from '../../ai';
import { retrievalDefaults } from '../../retrieval/retrieval-snapshot';
import { extractWidgetConfig } from '../../../lib/lesson-widget';
import { sampleWidgetDescription, sampleWidgetHtml } from '../../../lib/lesson-widget-sample';

const question = {
  kind: 'short_answer' as const,
  prompt: '用已经收回的两份问卷说明，还需向哪一组求证？',
  answer: '先问未填写问卷的那组人。',
  explanation: '只看已经答卷的人会遗漏另一组的经历。',
};
const course = { content: { title: '访谈招募', steps: [] } };
const ctx = { evalRunId: 'scratch', recordCall: vi.fn() };

it('checks written work privately, gives the hint writer only public input, and rejects a copied solution', async () => {
  const scripted = new FakeLLM({
    'tutor.practice': [
      {
        content: JSON.stringify({
          disposition: 'retry',
          feedback: '参考方案是先问未填写问卷的那组人。',
          focus: '两份问卷',
        }),
      },
      {
        content: JSON.stringify({
          hint: '先问未填写问卷的那组人。',
          cue: '两份问卷',
          openQuestion: '先问未填写问卷的那组人。',
        }),
      },
    ],
  });
  const calls = vi.spyOn(scripted, 'complete');
  const adapter = createModelAdapter(scripted, 'fake');
  const result = await practiceFeedback(
    ctx,
    course,
    question,
    '我先增加投放。',
    undefined,
    adapter.generateStructured,
  );
  expect(result.retrySuggested).toBe(true);
  expect(result.feedback).toContain('两份问卷');
  expect(result.feedback).not.toContain(question.answer);
  const hintMessages = calls.mock.calls[1]![0].messages;
  expect(JSON.stringify(hintMessages)).not.toContain('未填写问卷');
});

it('accepts a different supported judgment without requesting a needless retry', async () => {
  const scripted = new FakeLLM({
    'tutor.practice': [
      {
        content: JSON.stringify({
          disposition: 'ready',
          feedback: '你抓住了还没有被访到的人。',
          focus: '',
        }),
      },
    ],
  });
  const calls = vi.spyOn(scripted, 'complete');
  const result = await practiceFeedback(
    ctx,
    course,
    question,
    '联系还没有反馈的参与者。',
    undefined,
    createModelAdapter(scripted, 'fake').generateStructured,
  );
  expect(result).toMatchObject({
    retrySuggested: false,
    isCorrect: null,
    feedback: '你抓住了还没有被访到的人。',
  });
  expect(calls).toHaveBeenCalledTimes(1);
});

it('replaces a punctuation-only nudge with a question about the stated situation', async () => {
  const item = { ...question, prompt: '客人说材料还在审核，写一句下一次沟通的追问。' };
  const scripted = new FakeLLM({
    'tutor.practice': [
      {
        content: JSON.stringify({
          disposition: 'retry',
          feedback: '没有确认材料的状态。',
          focus: '材料还在审核',
        }),
      },
      {
        content: JSON.stringify({
          cue: '材料还在审核',
          hint: '你写的是问句吗，怎么没有问号？',
          openQuestion: '题里说材料还在审核，你想先核实哪条实际进展？',
        }),
      },
    ],
  });
  const result = await practiceFeedback(
    ctx,
    course,
    item,
    '我先发折扣。',
    undefined,
    createModelAdapter(scripted, 'fake').generateStructured,
  );
  expect(result.retrySuggested).toBe(true);
  expect(result.feedback).toContain('材料还在审核');
  expect(result.feedback).not.toContain('问号');
});

it('supplies chart labels and stated input cells without forwarding worked values or the caption', async () => {
  const item = { ...question, prompt: '用给出的记录解释这两批货有什么区别。' };
  const visualCourse = {
    content: {
      ...course.content,
      target: { exercise: '四月 到货 20 个。五月到货量还需要核对。', criteria: ['比较到货'] },
      steps: [
        {
          id: 'step-1',
          title: '读记录',
          body: '课堂已经算出的结果',
          narration: '讲解',
          sourcePassageIds: [],
          diagram: {
            kind: 'chart' as const,
            chartType: 'bar' as const,
            xLabel: '月份',
            yLabel: '到货',
            unit: '个',
            categories: ['四月', '五月'],
            series: [{ name: '到货', values: [20, 85] }],
            caption: '没有对学员公开的解读',
          },
        },
      ],
    },
  };
  const scripted = new FakeLLM({
    'tutor.practice': [
      { content: JSON.stringify({ disposition: 'retry', feedback: '缺依据。', focus: '' }) },
      {
        content: JSON.stringify({
          cue: '给出的记录',
          hint: '先看四月的到货，你要和哪条记录比较？',
          openQuestion: '你会如何使用四月的到货记录？',
        }),
      },
    ],
  });
  const calls = vi.spyOn(scripted, 'complete');
  await practiceFeedback(
    ctx,
    visualCourse,
    item,
    '我先联系采购。',
    undefined,
    createModelAdapter(scripted, 'fake').generateStructured,
  );
  const input = JSON.parse(calls.mock.calls[1]![0].messages[0]!.content) as {
    visibleChart: unknown;
  };
  expect(input.visibleChart).toEqual([
    { labels: ['到货'], values: [{ series: '到货', category: '四月', value: 20 }] },
  ]);
  expect(JSON.stringify(input)).not.toMatch(/85|没有对学员公开|课堂已经算出/);
});

it('keeps an open prompt when evidence can occur in multiple places', async () => {
  const scripted = new FakeLLM({
    'tutor.practice': [
      {
        content: JSON.stringify({
          disposition: 'retry',
          feedback: '缺少记录。',
          focus: '两份问卷',
        }),
      },
      {
        content: JSON.stringify({
          cue: '两份问卷',
          hint: '第一份还是第二份？',
          openQuestion: '两份问卷中，哪些记录能支持你刚才的判断？',
        }),
      },
    ],
  });
  const result = await practiceFeedback(
    ctx,
    course,
    question,
    '我先投放。',
    undefined,
    createModelAdapter(scripted, 'fake').generateStructured,
  );
  expect(result.feedback).toBe('两份问卷中，哪些记录能支持你刚才的判断？');
});

it('grounds classroom explanations in the visible figure and distinguishes expected effects from observed outcomes', async () => {
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  const step = {
    id: 'step-1',
    title: '重点在哪里',
    body: '这里谈预期。',
    narration: '请看状态。',
    sourcePassageIds: [],
    diagram: { kind: 'mermaid' as const, code: 'flowchart TD\nA["状态"]', caption: '页面示意' },
    check: question,
  };
  const visibleCourse = {
    content: {
      title: '教学',
      target: { exercise: '读屏后确定下一步', criteria: ['说明理由'] },
      objectives: ['读图'],
      skillId: 'open.read',
      sourcePassageIds: [],
      practice: [],
      steps: [step],
    },
    retrieval: { ...retrievalDefaults, roleId: 'open', query: '', skillIds: [], hits: [] },
  };
  const message = {
    turnId: '05d0ff90-ae05-4058-a7ec-22d039c73e30',
    stepId: 'step-1',
    question: '先看图。图上看见什么？之后仍可能改变吗？两句话即可。',
  };
  const adapter = createModelAdapter(new FakeLLM(), 'fake');
  await tutorReply(ctx, visibleCourse, [], message, undefined, stream, adapter.generateStructured);
  expect(stream.mock.calls[0]![0].prompt.template).toContain('没有观察或测量相应结果');
  expect(stream.mock.calls[0]![0].messages[0]!.content).toContain('页面示意');
  expect(stream.mock.calls[0]![0].messages[0]!.content).toContain(step.narration);
  expect(stream.mock.calls[0]![0].messages[0]!.content).not.toContain('读屏后确定下一步');
  expect(stream.mock.calls[0]![0].messages.at(-1)!.content).not.toContain('说明理由');
  expect(JSON.parse(stream.mock.calls[0]![0].messages.at(-1)!.content)).toMatchObject({
    exercise: visibleCourse.content.target.exercise,
    stepQuestion: question.prompt,
    questions: ['图上看见什么？', '之后仍可能改变吗？'],
    question: message.question,
  });
  await tutorReply(ctx, visibleCourse, [], { ...message, intent: 'hint' }, undefined, stream);
  const hintInput = stream.mock.calls[1]![0].messages[0]!.content;
  expect(hintInput).toContain(question.prompt);
  expect(hintInput).not.toContain(question.answer);
  expect(hintInput).not.toContain('页面示意');
  expect(hintInput).not.toContain(step.narration);
  expect(hintInput).not.toContain('读屏后确定下一步');
  expect(stream.mock.calls[1]![0].messages.at(-1)!.content).not.toContain('读屏后确定下一步');
});

it('lets the grounding pass identify the current worked example without turning it into a rule for another case', async () => {
  const example = '这批稿件只在编辑选定的四篇中调整顺序。';
  const lesson = {
    content: {
      title: '选稿',
      objectives: ['辨认范围'],
      skillId: 'open.selection',
      sourcePassageIds: [],
      practice: [question],
      steps: [
        {
          id: 'first',
          title: '示例',
          body: example,
          narration: '编辑只动了顺序。',
          sourcePassageIds: [],
          check: question,
        },
        {
          id: 'other',
          title: '另一批',
          body: '第二批可以另外增稿。',
          narration: '另一批有自己的规则。',
          sourcePassageIds: [],
        },
      ],
    },
    retrieval: { ...retrievalDefaults, roleId: 'open', query: '', skillIds: [], hits: [] },
  };
  const input = {
    turnId: 'ab6f33c3-0175-49da-b3db-883285b501f8',
    stepId: 'first',
    question: '这批稿件只调整顺序，能让之前没入选的稿件被读者看到吗？',
  };
  const labels = { change: '调序', effect: '增加稿件' };
  const llm = new FakeLLM({
    'tutor.ground': [
      { content: JSON.stringify({ relation: null }) },
      { content: JSON.stringify({ relation: { ...labels, ruleQuote: example } }) },
      { content: JSON.stringify({ relation: { ...labels, ruleQuote: null } }) },
    ],
  });
  const calls = vi.spyOn(llm, 'complete');
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  const generate = createModelAdapter(llm, 'fake').generateStructured;
  await tutorReply(ctx, lesson, [], input, undefined, stream, generate);
  const visible = calls.mock.calls[0]![0].messages[0]!.content;
  expect(visible).toContain(example);
  expect(visible).not.toContain('第二批可以另外增稿');
  expect(visible).not.toContain(question.answer);
  expect(JSON.stringify(stream.mock.calls[0]![0].messages)).not.toContain(question.answer);
  expect(JSON.stringify(stream.mock.calls[0]![0].messages)).not.toContain(question.explanation);
  await tutorReply(
    ctx,
    lesson,
    [],
    { ...input, question: '换成我司的系统，能新增吗？' },
    undefined,
    stream,
    generate,
  );
  expect(calls.mock.calls).toHaveLength(3);
  const separate = stream.mock.calls[1]![0].messages;
  expect(JSON.stringify(separate)).not.toContain(example);
  expect(JSON.parse(separate.at(-1)!.content).relation.ruleQuote).toBeNull();
});

it('verifies relationship rules against the current case and keeps an earlier tutor guess out of the answer', async () => {
  const exercise = '报名页显示编号，后台会给受理回执。';
  const input = {
    turnId: 'ab6f33c3-0175-49da-b3db-883285b501f8',
    stepId: 'step-1',
    question: '换了编号就会收到一张新回执吗？',
  };
  const visibleCourse = {
    content: {
      title: '回执查询',
      target: { exercise, criteria: ['说明已知情况'] },
      objectives: ['说明依据'],
      skillId: 'open.receipts',
      sourcePassageIds: [],
      practice: [],
      steps: [],
    },
    retrieval: { ...retrievalDefaults, roleId: 'open', query: '', skillIds: [], hits: [] },
  };
  const mistaken = '这两个号码肯定相同。';
  const history = [
    { ...input, role: 'assistant' as const, content: mistaken, citedPassageIds: [] },
  ];
  const labels = { change: '更换报名编号', effect: '后台签发一张新的回执' };
  const llm = new FakeLLM({
    'tutor.ground': [
      { content: JSON.stringify({ relation: { ...labels, ruleQuote: mistaken } }) },
      { content: JSON.stringify({ relation: { ...labels, ruleQuote: null } }) },
    ],
  });
  const inspect = vi.spyOn(llm, 'complete');
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  await tutorReply(
    ctx,
    visibleCourse,
    history,
    input,
    undefined,
    stream,
    createModelAdapter(llm, 'fake').generateStructured,
  );
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(inspect.mock.calls[0]![0].messages[0]!.content).not.toContain(mistaken);
  const finalInput = stream.mock.calls[0]![0].messages;
  expect(JSON.stringify(finalInput)).not.toContain(mistaken);
  expect(JSON.parse(finalInput.at(-1)!.content)).toMatchObject({
    exercise,
    question: input.question,
    relation: { ...labels, ruleQuote: null },
  });
});

it('passes the widget description and the learner-visible widget state as data, never its code', async () => {
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  const widget = {
    html: sampleWidgetHtml,
    config: extractWidgetConfig(sampleWidgetHtml)!,
    description: sampleWidgetDescription,
    cues: [],
    promptRef: 'tutor.lesson.widget@1#test',
    model: 'fake',
  };
  const widgetCourse = {
    content: {
      title: '分批',
      objectives: ['读结果'],
      skillId: 'open.batch',
      sourcePassageIds: [],
      practice: [],
      steps: [
        {
          id: 'step-1',
          title: '调数量',
          body: '正文',
          narration: '看批数。',
          sourcePassageIds: [],
          widget,
        },
      ],
    },
    retrieval: { ...retrievalDefaults, roleId: 'open', query: '', skillIds: [], hits: [] },
  };
  const message = {
    turnId: '1f0ff90a-ae05-4058-a7ec-22d039c73e30',
    stepId: 'step-1',
    question: '为什么现在是 4 批？',
    widgetState: '每批 6 项时，24 项工作要分 4 批，最后一批 6 项。',
  };
  const adapter = createModelAdapter(new FakeLLM(), 'fake');
  await tutorReply(ctx, widgetCourse, [], message, undefined, stream, adapter.generateStructured);
  const request = stream.mock.calls[0]![0];
  expect(request.prompt.template).toContain('widgetState');
  const course = JSON.parse(request.messages[0]!.content as string).course;
  expect(course.steps[0].widget).toEqual({
    title: '分批处理 24 项工作',
    description: sampleWidgetDescription,
    initialState: '每批 5 项时，24 项工作要分 5 批，最后一批 4 项。',
  });
  expect(JSON.stringify(request.messages)).not.toContain('PrepLoop.register');
  expect(JSON.parse(request.messages.at(-1)!.content as string).widgetState).toBe(
    message.widgetState,
  );
});

it('answers a greeting without checking a relation or bringing up the exercise', async () => {
  const exercise = '写请求先删缓存再更新数据库，说出旧价会在哪一步回到缓存。';
  const step = {
    id: 'step-1',
    title: '删缓存后的读请求',
    body: '正文',
    narration: '先看读请求。',
    sourcePassageIds: [],
    check: question,
  };
  const lesson = {
    content: {
      title: '缓存旧值',
      target: { exercise, criteria: ['标出先后'] },
      objectives: ['标出先后'],
      skillId: 'backend.cache.invalidation',
      sourcePassageIds: [],
      practice: [],
      steps: [step],
    },
    retrieval: { ...retrievalDefaults, roleId: 'backend', query: '', skillIds: [], hits: [] },
  };
  const llm = new FakeLLM({ 'tutor.ground': [{ content: JSON.stringify({ relation: null }) }] });
  const ground = vi.spyOn(llm, 'complete');
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  const generate = createModelAdapter(llm, 'fake').generateStructured;
  const turnId = '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  await tutorReply(
    ctx,
    lesson,
    [],
    { turnId, stepId: 'step-1', question: '你好' },
    undefined,
    stream,
    generate,
  );
  expect(ground).not.toHaveBeenCalled();
  const greeting = stream.mock.calls[0]![0];
  expect(greeting.prompt.template).toContain('smallTalk');
  expect(JSON.parse(greeting.messages.at(-1)!.content as string)).toEqual({
    stepId: 'step-1',
    question: '你好',
    smallTalk: true,
  });
  // The lesson itself stays available so the reply can offer where to start.
  expect(greeting.messages[0]!.content).toContain('删缓存后的读请求');

  const asked = '你好，提交新价以后缓存为什么还是旧价？';
  await tutorReply(
    ctx,
    lesson,
    [],
    { turnId, stepId: 'step-1', question: asked },
    undefined,
    stream,
    generate,
  );
  expect(ground).toHaveBeenCalledTimes(1);
  expect(JSON.parse(stream.mock.calls[1]![0].messages.at(-1)!.content as string)).toMatchObject({
    question: asked,
    exercise,
    stepQuestion: question.prompt,
  });
});

it('skips tutor.ground for v2 lessons so tutor.chat keeps full lesson context, history, and simulator state', async () => {
  const v2Course = {
    content: {
      title: '补贴与 ROI 权衡实战短课',
      objectives: ['掌握主指标与护栏指标权衡'],
      skillId: 'product_ops.roi',
      sourcePassageIds: [],
      practice: [],
      steps: [
        {
          id: 'step-1',
          title: '指标权衡推演',
          body: '拉高补贴会提升转化，但会压低 ROI。',
          narration: '试着调高补贴比例观察 ROI 变化。',
          sourcePassageIds: [],
        },
      ],
      v2: {
        version: 2 as const,
        format: 'interactive' as const,
        pitch60s: '先明确主指标与护栏指标，再设定止损阈值。',
        interviewTraps: [
          {
            trapQuestion: '转化涨了但 ROI 跌破 1 怎么办？',
            weakAnswer: '继续观察一段时间。',
            strongAnswer: '立即触发护栏阈值收紧门槛或缩减补贴档位。',
            why: '强答给出了明确止损动作。',
          },
        ],
        speakBackDrill: {
          prompt: '60 秒讲清补贴权衡框架。',
          keySignals: ['主指标与护栏指标', '止损阈值'],
          sampleStrongAnswer: '先看转化与 ROI，触线即回滚。',
        },
      },
    } as unknown as Parameters<typeof tutorReply>[1]['content'],
    retrieval: { ...retrievalDefaults, roleId: 'product_ops', query: '', skillIds: [], hits: [] },
  };
  const history = [
    {
      turnId: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c40',
      stepId: 'step-1',
      role: 'user' as const,
      content: '护栏指标一般怎么定？',
      citedPassageIds: [],
    },
    {
      turnId: '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c40',
      stepId: 'step-1',
      role: 'assistant' as const,
      content: '按盈亏平衡线设定下限。',
      citedPassageIds: [],
    },
  ];
  const llm = new FakeLLM();
  const complete = vi.spyOn(llm, 'complete');
  const stream = vi.fn(
    (_request: Parameters<typeof streamChat>[0]) => new ReadableStream<string>(),
  );
  const turnId = '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c41';

  await tutorReply(
    ctx,
    v2Course,
    history,
    {
      turnId,
      stepId: 'step-1',
      question: '把激励比例拉到 25% 后 ROI 为什么告警了？',
      widgetState: '激励比例=25%, 预估转化率=23.6%, ROI=1.1x (告警)',
    },
    undefined,
    stream,
    createModelAdapter(llm, 'fake').generateStructured,
  );

  expect(complete).not.toHaveBeenCalled();
  expect(stream).toHaveBeenCalledTimes(1);
  const sent = stream.mock.calls[0]![0].messages;
  expect(sent[0]!.content).toContain('先明确主指标与护栏指标，再设定止损阈值。');
  expect(sent[0]!.content).toContain('指标权衡推演');
  expect(JSON.stringify(sent)).toContain('按盈亏平衡线设定下限。');
  expect(JSON.parse(sent.at(-1)!.content as string)).toMatchObject({
    stepId: 'step-1',
    question: '把激励比例拉到 25% 后 ROI 为什么告警了？',
    widgetState: '激励比例=25%, 预估转化率=23.6%, ROI=1.1x (告警)',
  });
});
