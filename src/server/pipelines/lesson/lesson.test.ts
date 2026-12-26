import { expect, it, vi } from 'vitest';
import { jobProgressSchema } from '../../jobs/types';
import { createModelAdapter } from '../../ai/model';
import { generationParams } from '../../ai/config';
import { FakeLLM } from '../../ai/fake';
import { loadRoleConfig } from '../../content/load-role-config';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { draftSchema, tutorSchema } from '../../agents/tutor/schema';
import { flowDiagramSchema } from '../../../lib/flow-diagram';
import { currentDiagram, diagramSchema, lessonSchema, practiceSchema } from '../../../lib/lesson';
import { tryLocalLessonRevision } from '../../agents/tutor/local-revision';
import { stageSentences } from '../../../lib/narration-sentences';
import { LessonQualityError, planCheckpointSchema, prepareLesson, runLesson } from './index';
import { ModelCallError } from '../../ai/types';

it('keeps reasoning enabled and independent review at full effort while drafting efficiently', () => {
  for (const purpose of [
    'lesson.plan',
    'lesson.generate',
    'lesson.revise',
    'lesson.widget',
  ] as const)
    expect(generationParams(purpose, 'json_object')).toMatchObject({
      thinking: 'enabled',
      reasoningEffort: 'low',
    });
  for (const purpose of [
    'lesson.audit',
    'lesson.audit_opening',
    'lesson.check_choice',
    'lesson.solve_choice',
    'lesson.transfer',
    'review.verify',
  ] as const)
    expect(generationParams(purpose, 'json_object')).toMatchObject({
      thinking: 'enabled',
      reasoningEffort: 'high',
    });
});

it('resumes a finished continuation after the opening audit failed without regenerating the draft', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    'backend.cache.invalidation',
    null,
  )!;
  const recordCall = vi.fn();
  const ctx = { evalRunId: 'unit', recordCall };
  const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const interrupted: typeof model = async (request) => {
    if (request.purpose === 'lesson.audit_opening') throw new ModelCallError('provider_error');
    return model(request);
  };
  const saved = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  await expect(
    runLesson(input, ctx, undefined, interrupted, undefined, saved, [], undefined, true, true),
  ).rejects.toMatchObject({ code: 'provider_error' });
  const prior = recordCall.mock.calls.find(([row]) => row.purpose === 'lesson.generate')![0];
  const latest = planCheckpointSchema.parse(JSON.parse(JSON.stringify(saved.mock.lastCall?.[1])));
  expect(latest.openingAudit).toBeUndefined();
  recordCall.mockClear();
  const resumed = await runLesson(
    input,
    ctx,
    undefined,
    model,
    latest,
    undefined,
    [],
    undefined,
    true,
    true,
  );
  expect(recordCall.mock.calls.map(([row]) => row.purpose)).toEqual([
    'lesson.audit_opening',
    'lesson.audit',
  ]);
  expect(resumed.call.invocationId).toBe(prior.invocationId);
  expect(resumed.content.steps[0]?.body).toBe(latest.opening?.output.steps[0]?.body);
});

it('resumes the audited opening when writing the continuation was interrupted', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    'backend.cache.invalidation',
    null,
  )!;
  const recordCall = vi.fn();
  const ctx = { evalRunId: 'unit', recordCall };
  const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const interrupted: typeof model = async (request) => {
    if (request.purpose === 'lesson.generate') throw new ModelCallError('provider_error');
    return model(request);
  };
  const saved = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  await expect(
    runLesson(input, ctx, undefined, interrupted, undefined, saved, [], undefined, true, true),
  ).rejects.toMatchObject({ code: 'provider_error' });
  const latest = planCheckpointSchema.parse(vi.mocked(saved).mock.lastCall?.[1]);
  expect(latest.opening?.output.steps).toHaveLength(1);
  expect(latest.openingAudit?.output.accuracy.ok).toBe(true);
  recordCall.mockClear();
  const resumed = await runLesson(
    input,
    ctx,
    undefined,
    model,
    latest,
    undefined,
    [],
    undefined,
    true,
    true,
  );
  expect(recordCall.mock.calls.map(([row]) => row.purpose)).toEqual([
    'lesson.generate',
    'lesson.audit',
  ]);
  expect(resumed.content.steps[0]?.body).toBe(latest.opening?.output.steps[0]?.body);
});

it('lets the complete reviewer independently check reservations about the actual opening', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    'backend.cache.invalidation',
    null,
  )!;
  const pass = { ok: true, quote: 'line-1', reason: '条件和动作一致。' };
  const reason = '分组的单位未说明。';
  const fake = new FakeLLM({
    'lesson.audit_opening': [
      {
        content: JSON.stringify({
          accuracy: pass,
          scope: pass,
          delivery: { ...pass, ok: false, reason },
        }),
      },
    ],
  });
  const requests = vi.spyOn(fake, 'complete');
  const model = createModelAdapter(fake, 'fake').generateStructured;
  await runLesson(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    model,
    undefined,
    undefined,
    [],
    undefined,
    true,
    true,
  );
  const whole = requests.mock.calls.find(([call]) => call.purpose === 'lesson.audit')?.[0];
  expect(JSON.parse(whole!.messages[0]!.content).openingConcerns).toEqual([
    { name: 'delivery', reason },
  ]);
  expect(whole?.messages[0]!.content).not.toContain(pass.reason);
});

it('cancels both pending segments before any partial or full review can publish', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    'backend.cache.invalidation',
    null,
  )!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const controller = new AbortController();
  const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const cancelled: string[] = [];
  let pending = 0;
  const generate: typeof model = async (request) => {
    if (request.purpose === 'lesson.generate' || request.purpose === 'lesson.audit_opening') {
      if (++pending === 2) controller.abort();
      try {
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        request.signal?.throwIfAborted();
      } catch (error) {
        cancelled.push(request.purpose);
        throw error;
      }
    }
    return model(request);
  };
  const saved = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  await expect(
    runLesson(input, ctx, controller.signal, generate, undefined, saved, [], undefined, true, true),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancelled.sort()).toEqual(['lesson.audit_opening', 'lesson.generate']);
  expect(saved.mock.calls.every(([stage]) => stage === 'generating')).toBe(true);
  expect(planCheckpointSchema.parse(saved.mock.lastCall?.[1]).openingAudit).toBeUndefined();
});

it.each([
  ['backend', 'backend.cache.invalidation'],
  ['ai_app', 'ai_app.rag.retrieval'],
] as const)(
  'generates a scoped %s lesson and maps citations back to the original snapshot',
  async (roleId, skillId) => {
    const role = await loadRoleConfig(roleId);
    const input = prepareLesson(role, await loadKnowledgeCards(role), skillId, null)!;
    expect(input.materials.feedback).toBeNull();
    expect(input.retrieval.hits.length).toBeGreaterThan(0);
    if (roleId === 'ai_app') expect(input.materials.requirements.join('')).toContain('召回段落');
    const fake = new FakeLLM();
    const recordCall = vi.fn();
    const { content, call, finalAudit } = await runLesson(
      input,
      { evalRunId: 'unit', recordCall },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    expect(content.skillId).toBe(skillId);
    expect(content.practice).toEqual([]);
    expect(content.steps.every((step) => !step.check)).toBe(true);
    expect(finalAudit.output.checks.length).toBe(input.materials.criteria.length);
    expect(
      finalAudit.output.checks.every((check) =>
        content.steps.some((step) => step.id === check.task),
      ),
    ).toBe(true);
    expect(content.sourcePassageIds).toEqual([input.retrieval.hits[0]!.passageId]);
    expect(content.steps[0]!.sourcePassageIds).toEqual(content.sourcePassageIds);
    expect(call.promptRef).toMatch(/^tutor\.lesson@/);
    expect(recordCall.mock.calls.map(([row]) => row.purpose)).toEqual([
      'lesson.plan',
      'lesson.generate',
      'lesson.audit',
    ]);
    const diagram = content.steps[0]!.diagram;
    expect(diagram?.kind).toBe('flow');
    expect(flowDiagramSchema.safeParse(diagram).success).toBe(true);
    const schema = tutorSchema(1);
    const draft = {
      title: content.title,
      objectives: content.objectives,
      practice: content.practice,
      steps: content.steps.map((s) => ({
        title: s.title,
        body: s.body,
        narration: s.narration,
        diagram: s.diagram,
        check: s.check,
        sourceNumbers: s.sourcePassageIds.length ? [2] : [],
      })),
    };
    expect(schema.safeParse(draft).success).toBe(false);
    draft.steps[0]!.sourceNumbers = [1];
    expect(schema.safeParse(draft).success).toBe(true);
  },
);

it('keeps new openings brief without cutting off later explanations or rejecting saved drafts', () => {
  const atLimit = '甲'.repeat(95);
  const long = atLimit + '乙';
  const opening = {
    title: '眼前的决定',
    body: '说明眼前的情况和依据。',
    narration: atLimit,
    sourceNumbers: [],
    diagram: {
      kind: 'flow',
      direction: 'right',
      nodes: [
        { id: 'a', label: '甲' },
        { id: 'b', label: '乙' },
      ],
      edges: [{ from: 'a', to: 'b' }],
      caption: '先后顺序',
    },
  };
  const next = { ...opening, narration: long };
  const draft = { title: '例子', objectives: ['说明理由'], practice: [], steps: [opening, next] };
  const schema = tutorSchema(0);
  expect(schema.safeParse(draft).success).toBe(true);
  expect(tutorSchema(0, 'capacity').safeParse(draft).success).toBe(false);
  const previous = { ...draft, steps: [next, next] };
  expect(draftSchema.safeParse(previous).success).toBe(true);
  const checked = schema.safeParse(previous);
  expect(checked.error?.issues[0]?.path).toEqual(['steps', 0, 'narration']);
});

it('writes new diagrams as flow or sequence data while saved Mermaid drafts stay readable', () => {
  const legacy = {
    title: '旧稿',
    body: '说明眼前的情况和依据。',
    narration: '先看图。',
    sourceNumbers: [],
    diagram: {
      kind: 'mermaid',
      code: 'flowchart TD\nA["甲"]\nB["乙"]\nA --> B',
      caption: '先后顺序',
    },
  };
  const draft = { title: '例子', objectives: ['说明理由'], practice: [], steps: [legacy, legacy] };
  expect(draftSchema.safeParse(draft).success).toBe(true);
  expect(tutorSchema(0).safeParse(draft).success).toBe(false);
});

it('publishes narration pointers as written and highlights only the ones that name a diagram node', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const plain = await runLesson(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const [opening, ...rest] = plain.initial.output.steps;
  expect(opening?.diagram?.kind).toBe('flow');
  const pointed = {
    ...plain.initial.output,
    steps: [
      {
        ...opening!,
        narration: '先看题目给的事实。再看没有画出的环节。然后看这次选择。最后说回结论。',
        // An existing node, an unknown node, an overlong id and an object the schema cannot read.
        focus: ['facts', 'nowhere', 'x'.repeat(40), { id: 'choice' }],
      },
      ...rest,
    ],
  };
  const recordCall = vi.fn();
  const { content } = await runLesson(
    input,
    { evalRunId: 'unit', recordCall },
    undefined,
    createModelAdapter(
      new FakeLLM({
        'lesson.generate': [{ content: JSON.stringify(pointed) }],
        'lesson.audit': [{ content: JSON.stringify(plain.audit.output) }],
      }),
      'fake',
    ).generateStructured,
  );
  // Malformed pointers neither block publication nor cost a schema retry.
  expect(recordCall.mock.calls.map(([row]) => row.purpose)).toEqual([
    'lesson.plan',
    'lesson.generate',
    'lesson.audit',
  ]);
  const step = content.steps[0]!;
  expect(step.focus).toEqual(['facts', 'nowhere', null, null]);
  const drawn = step.diagram && currentDiagram(step.diagram);
  expect(stageSentences(step.narration, step.focus, drawn)).toEqual([
    { text: '先看题目给的事实。', node: 'facts' },
    { text: '再看没有画出的环节。' },
    { text: '然后看这次选择。' },
    { text: '最后说回结论。' },
  ]);
  // Lessons saved before O1-23 have no pointers and keep playing as before.
  const { focus: _dropped, ...legacy } = step;
  expect(lessonSchema.shape.steps.element.parse(legacy).focus).toBeUndefined();
});

it('checks numerical chart series against the displayed categories, unit and finite plotting bounds', () => {
  const chart = {
    kind: 'chart',
    chartType: 'line',
    xLabel: '周次',
    yLabel: '完成率',
    unit: '%',
    categories: ['第一周', '第二周', '第三周'],
    series: [
      { name: '渠道甲', values: [34, 37, 40] },
      { name: '渠道乙', values: [48, 50, 49] },
    ],
    caption: '两种渠道第二周均有上升。',
  };
  expect(diagramSchema.safeParse(chart).success).toBe(true);
  expect(diagramSchema.safeParse({ ...chart, chartType: 'bar' }).success).toBe(true);
  for (const invalid of [
    { ...chart, series: [chart.series[0], chart.series[0]] },
    { ...chart, categories: ['第一周', '第一周', '第三周'] },
    { ...chart, series: [{ name: '渠道甲', values: [1, 2] }] },
    { ...chart, series: [{ name: '渠道甲', values: [1, Infinity, 3] }] },
    { ...chart, unit: '' },
  ])
    expect(diagramSchema.safeParse(invalid).success).toBe(false);
});

it('requires two genuinely different layouts of exactly the same content', () => {
  const a = {
    title: '方案一',
    layout: 'stack',
    order: ['subject', 'when'],
    emphasis: 'subject',
    emphasisStyle: 'size',
  };
  const b = { ...a, title: '方案二', emphasis: 'when' };
  const comparison = {
    kind: 'layout_comparison',
    items: [
      { id: 'subject', text: '参观开放日' },
      { id: 'when', text: '周五下午三点' },
    ],
    variants: [a, b],
    caption: '两版强调了不同的文字。',
  };
  expect(diagramSchema.safeParse(comparison).success).toBe(true);
  for (const invalid of [
    { ...a, title: '只换一个名称' },
    { ...b, order: ['when', 'when'] },
    { ...b, order: ['subject', 'outside'] },
    { ...b, emphasis: 'outside' },
    { ...b, css: 'font-size: 200px' },
  ])
    expect(diagramSchema.safeParse({ ...comparison, variants: [a, invalid] }).success).toBe(false);
});

it('rejects a single-choice answer outside the options and duplicate options', () => {
  const question = {
    kind: 'single_choice',
    prompt: '先检查哪个阶段？',
    options: ['候选', '上下文'],
    answer: '候选',
    explanation: '先看候选是否保留了证据。',
  };
  expect(practiceSchema.safeParse(question).success).toBe(true);
  expect(practiceSchema.safeParse({ ...question, answer: 'A' }).success).toBe(false);
  expect(practiceSchema.safeParse({ ...question, options: ['候选', '候选'] }).success).toBe(false);
});

it('keeps the route exercise and criteria ahead of optional bank material', async () => {
  const role = await loadRoleConfig('backend');
  const cards = await loadKnowledgeCards(role);
  const skillId = 'backend.practice1.topic1';
  role.skills.push({
    areaId: 'practice1',
    title: '规划主题',
    topics: [{ skillId, title: '自定练习' }],
  });
  const route = {
    catalogSkill: null,
    title: '估算缓存空间',
    exercise: '用记录数和对象大小算出需要的空间。',
    criteria: ['给出算式并交代额外开销'],
    learningGoal: '选择能验证的容量方案。',
  };
  const input = prepareLesson(role, cards, skillId, null, route)!;
  expect(input.materials).toMatchObject({
    skill: route.title,
    exercise: route.exercise,
    criteria: route.criteria,
    questionReferences: [],
    requirements: [],
  });
  expect(input.retrieval.query).toContain(route.exercise);
  expect(input.retrieval.skillIds).toEqual([]);
  const first = await runLesson(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  expect(first.content.target).toEqual({ exercise: route.exercise, criteria: route.criteria });
  const uncited = {
    ...first.initial.output,
    steps: first.initial.output.steps.map((s) => ({ ...s, sourceNumbers: [] })),
  };
  const schema = tutorSchema(cards.length);
  const choiceOnly = {
    kind: 'single_choice',
    prompt: '哪个是正确结果？',
    options: ['甲', '乙'],
    answer: '甲',
    explanation: '甲符合题设。',
  };
  const embedded = uncited.steps.map((s, i) => (i ? s : { ...s, check: choiceOnly }));
  expect(schema.safeParse(uncited).success).toBe(true);
  expect(schema.safeParse({ ...uncited, steps: embedded, practice: [] }).success).toBe(true);
  expect(schema.safeParse({ ...uncited, practice: [] }).success).toBe(true);
  expect(schema.safeParse({ ...uncited, steps: embedded, practice: [choiceOnly] }).success).toBe(
    false,
  );
  expect(
    schema.safeParse({
      ...uncited,
      steps: uncited.steps.map((s, i) => (i ? s : { ...s, diagram: undefined })),
    }).success,
  ).toBe(false);
  // Existing courses with more than one quiz can still be opened.
  expect(
    lessonSchema.safeParse({
      ...first.content,
      steps: first.content.steps.map((s) => ({ ...s, check: choiceOnly })),
      practice: [choiceOnly, choiceOnly],
    }).success,
  ).toBe(true);
});

it('keeps bank activities for equivalent tasks and drops them for original tasks in another role', async () => {
  const role = await loadRoleConfig('ai_app');
  const cards = await loadKnowledgeCards(role);
  const skillId = 'ai_app.rag.retrieval';
  const route = {
    title: '诊断检索结果',
    exercise: '对比两次召回记录后指出证据数目。',
    criteria: ['统计候选召回段落并说明差异。'],
    learningGoal: '准备 AI 应用面试',
  };
  const matched = prepareLesson(role, cards, skillId, null, { ...route, catalogSkill: skillId })!;
  const original = prepareLesson(role, cards, skillId, null, { ...route, catalogSkill: null })!;
  expect(matched.materials.requirements.length).toBeGreaterThan(0);
  expect(original.materials.requirements).toEqual([]);
  expect(original.materials.passages).toEqual(matched.materials.passages);
  expect(prepareLesson(role, cards, skillId, null)!.materials.requirements.length).toBeGreaterThan(
    0,
  );
});

it('revises only anchored audit issues and can resume the same draft', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const full = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const edits = [{ quote: full.initial.output.title, instruction: '把开场写成熟悉的工作语言。' }];
  const corrected = { ...full.initial.output, title: '下一次轮到你怎么处理' };
  const recording = vi.fn();
  const result = await runLesson(
    input,
    { ...ctx, recordCall: recording },
    undefined,
    createModelAdapter(
      new FakeLLM({
        'lesson.audit': [
          { content: JSON.stringify({ ...full.audit.output, edits }) },
          { content: JSON.stringify(full.audit.output) },
        ],
        'lesson.revise': [{ content: JSON.stringify(corrected) }],
      }),
      'fake',
    ).generateStructured,
    { initial: full.initial },
  );
  expect(result.content.title).toBe(corrected.title);
  expect(result.finalAudit.output.edits).toEqual([]);
  expect(result.revisions[0]?.audit?.call.invocationId).toEqual(
    result.finalAudit.call.invocationId,
  );
  expect(recording.mock.calls.map(([r]) => r.purpose)).toEqual([
    'lesson.audit',
    'lesson.revise',
    'lesson.audit',
  ]);
  const invalid = {
    ...full.audit.output,
    edits: [{ quote: '初稿里没有的引文', instruction: '重写。' }],
  };
  await expect(
    runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': [
            { content: JSON.stringify(invalid) },
            { content: JSON.stringify(invalid) },
          ],
        }),
        'fake',
      ).generateStructured,
      { initial: full.initial },
    ),
  ).rejects.toMatchObject({ code: 'invalid_schema' });
});

it('plans before authoring, then keeps only an independently justified question at either placement', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const plain = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const q = {
    kind: 'short_answer' as const,
    prompt: '另一份材料有冲突记录，你先核实哪里？',
    answer: '仅供评阅的参考解法',
    explanation: '仅供评阅的解释',
  };
  const variation = { changedEvidence: '出现冲突记录。', differentDecision: '应先验证来源。' };
  const plan = { ...plain.plan!.output, variation };
  for (const placement of ['step', 'end']) {
    const draft = {
      ...plain.initial.output,
      steps: plain.initial.output.steps.map((s, i) =>
        placement === 'step' && i === 0 ? { ...s, check: q } : s,
      ),
      practice: placement === 'end' ? [q] : [],
    };
    for (const verdict of ['keep', 'omit'] as const) {
      const result = {
        verdict,
        taughtDecision: '示例只用一份材料。',
        testedDecision: '判断冲突时要先查哪处。',
        reason: '题面能定位到条件。',
        evidenceQuote: '冲突记录',
      };
      const transport = new FakeLLM({
        'lesson.plan': [{ content: JSON.stringify(plan) }],
        'lesson.generate': [{ content: JSON.stringify(draft) }],
        'lesson.transfer': [{ content: JSON.stringify(result) }],
      });
      const requests = vi.spyOn(transport, 'complete');
      const outcome = await runLesson(
        input,
        ctx,
        undefined,
        createModelAdapter(transport, 'fake').generateStructured,
        undefined,
        async (step, state) => {
          jobProgressSchema.parse({ step, state });
        },
      );
      expect(requests.mock.calls.map(([r]) => r.purpose)).toEqual([
        'lesson.plan',
        'lesson.generate',
        'lesson.audit',
        'lesson.transfer',
      ]);
      expect(requests.mock.calls[0]![0].messages[0]!.content).not.toMatch(
        /questionReferences|passages|requirements/,
      );
      const auditMaterials = JSON.parse(requests.mock.calls[2]![0].messages[0]!.content).materials;
      expect(auditMaterials).not.toHaveProperty('questionReferences');
      expect(auditMaterials).not.toHaveProperty('requirements');
      expect(auditMaterials.criteria).toEqual(input.materials.criteria);
      const transferInput = requests.mock.calls.at(-1)![0].messages[0]!.content;
      expect(transferInput).not.toMatch(/仅供评阅|differentDecision|changedEvidence/);
      expect(transferInput).toContain(q.prompt);
      expect(
        outcome.content.steps.filter((s) => s.check).length + outcome.content.practice.length,
      ).toBe(verdict === 'keep' ? 1 : 0);
      expect(outcome.content.independentJudgment).toBe(plan.judgment);
      const resumed = await runLesson(
        input,
        ctx,
        undefined,
        createModelAdapter(
          new FakeLLM({
            'lesson.plan': [],
            'lesson.generate': [],
            'lesson.audit': [],
            'lesson.transfer': [],
          }),
          'fake',
        ).generateStructured,
        outcome,
      );
      expect(resumed.content).toEqual(outcome.content);
    }
    const readOnly = await runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.generate': [{ content: JSON.stringify(draft) }],
          'lesson.transfer': [],
        }),
        'fake',
      ).generateStructured,
    );
    expect(readOnly.content.steps.some((s) => s.check)).toBe(false);
    expect(readOnly.content.practice).toHaveLength(0);
  }
});

it('withholds a choice when the blind reviewer independently selects a different option', async () => {
  const input = prepareLesson(
    await loadRoleConfig('backend'),
    [],
    'backend.cache.invalidation',
    null,
  )!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const plain = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const q = {
    kind: 'single_choice' as const,
    prompt: '新记录出现冲突，先确认哪里？',
    options: ['来源', '日期'],
    answer: '来源',
    explanation: '未公开题解',
  };
  const draft = { ...plain.initial.output, practice: [q] };
  const result = {
    verdict: 'keep',
    taughtDecision: '示范读取一份记录。',
    testedDecision: '找出冲突的来源。',
    evidenceQuote: '新记录出现冲突',
    reason: '条件改变。',
  };
  const variation = { changedEvidence: '两个记录冲突。', differentDecision: '需要选择信息源。' };
  for (const selectedOption of [1, 2]) {
    const fake = new FakeLLM({
      'lesson.transfer': [{ content: JSON.stringify({ ...result, selectedOption }) }],
    });
    const send = vi.spyOn(fake, 'complete');
    const outcome = await runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      {
        initial: { ...plain.initial, output: draft },
        plan: { ...plain.plan!, output: { ...plain.plan!.output, variation } },
        audit: plain.audit,
        transfer: { output: { ...result, verdict: 'keep' }, call: plain.audit.call },
      },
      async (step, state) => {
        jobProgressSchema.parse({ step, state });
      },
    );
    expect(outcome.content.practice).toHaveLength(selectedOption === 1 ? 1 : 0);
    expect(send.mock.calls.map(([request]) => request.purpose)).toEqual([
      'lesson.solve_choice',
      'lesson.transfer',
      ...(selectedOption === 1 ? ['lesson.check_choice'] : []),
    ]);
    expect(JSON.parse(send.mock.calls[0]![0].messages[0]!.content)).toEqual({ question: q.prompt });
    const inspected = JSON.parse(send.mock.calls[1]![0].messages[0]!.content);
    expect(inspected.blindSolution).toEqual(outcome.solution!.output);
    expect(inspected).not.toHaveProperty('answer');
    expect(send.mock.calls[1]![0].messages[0]!.content).not.toContain('未公开题解');
    const resumed = await runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.solve_choice': [],
          'lesson.transfer': [],
          'lesson.check_choice': [],
        }),
        'fake',
      ).generateStructured,
      outcome,
    );
    if (selectedOption === 1) {
      const retry = new FakeLLM({
        'lesson.solve_choice': [],
        'lesson.transfer': [],
        'lesson.check_choice': [
          {
            content: JSON.stringify({
              verdict: 'conflict',
              reason: '比较的对象不同。',
              optionQuote: '来源',
            }),
          },
        ],
      });
      const reviewed = await runLesson(
        input,
        ctx,
        undefined,
        createModelAdapter(retry, 'fake').generateStructured,
        { ...outcome, choiceCheck: undefined },
      );
      expect(reviewed.content.practice).toEqual([]);
    }
    expect(resumed.content).toEqual(outcome.content);
  }
});

it('keeps optional editorial notes but fails closed on unclassified findings and missing teaching', async () => {
  const input = prepareLesson(
    await loadRoleConfig('backend'),
    [],
    'backend.cache.invalidation',
    null,
  )!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const full = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const draft = full.initial.output;
  const edits = [
    { quote: draft.steps[1]!.body.slice(0, 8), instruction: '这句语气可以更自然。' },
    { quote: draft.title, instruction: '标题措辞可以更简洁。' },
  ];
  const commented = {
    ...full.audit.output,
    edits: edits.map((e) => ({ ...e, severity: 'polish', related: [], verify: '确认措辞。' })),
  };
  const missing = {
    ...commented,
    checks: full.audit.output.checks.map((check) => ({ ...check, task: null })),
  };
  const run = (audit: unknown) =>
    runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': Array.from({ length: 3 }, () => ({ content: JSON.stringify(audit) })),
        }),
        'fake',
      ).generateStructured,
      undefined,
      async (step, state) => {
        jobProgressSchema.parse({ step, state });
      },
    );
  const result = await run(commented);
  expect(result.revisions).toHaveLength(0);
  expect(result.content.reviewNotes).toEqual([{ stepId: 'step-2', ...edits[0] }, edits[1]]);
  expect(lessonSchema.parse(result.content)).toEqual(result.content);
  await expect(
    run({
      ...commented,
      edits: edits.map((e) => ({ ...e, related: [], verify: '复核教学说明。' })),
    }),
  ).rejects.toBeInstanceOf(LessonQualityError);
  await expect(run(missing)).rejects.toBeInstanceOf(LessonQualityError);
});

it('withholds an optional question that remaining audit comments dispute', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const plain = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const q = {
    kind: 'short_answer' as const,
    prompt: '另一份材料有冲突记录，你先核实哪里？',
    answer: '先核实写入时间。',
    explanation: '按写入时间判断先后。',
  };
  const plan = {
    ...plain.plan!.output,
    variation: { changedEvidence: '出现冲突记录。', differentDecision: '应先验证来源。' },
  };
  const draft = { ...plain.initial.output, practice: [q] };
  const audit = {
    ...plain.audit.output,
    edits: [
      {
        related: [],
        verify: '查询写入是否成功。',
        quote: q.answer,
        instruction: '参考答案缺少写入成功的前提。',
      },
    ],
  };
  const transport = new FakeLLM({
    'lesson.plan': [{ content: JSON.stringify(plan) }],
    'lesson.generate': [{ content: JSON.stringify(draft) }],
    'lesson.audit': Array.from({ length: 3 }, () => ({ content: JSON.stringify(audit) })),
    'lesson.transfer': [],
  });
  const result = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(transport, 'fake').generateStructured,
  );
  expect(result.content.practice).toEqual([]);
  expect(result.content.reviewNotes).toBeUndefined();
  expect(result.transfer).toBeUndefined();
});

it('applies a local patch to uniquely located teaching text and independently audits the whole draft', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const base = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const first = base.initial.output.steps[0]!;
  const quote = '直接拿另一份记录就能判断。';
  first.body = quote;
  const edits = [{ quote, instruction: '明确本步骤必须先检查记录对应的版本。' }];
  const corrected = '先比对记录的版本，再决定原来的检查是否适用。';
  const recordCall = vi.fn();
  const updated = await runLesson(
    input,
    { ...ctx, recordCall },
    undefined,
    createModelAdapter(
      new FakeLLM({
        'lesson.patch': [{ content: JSON.stringify({ replacements: [corrected] }) }],
        'lesson.audit': [
          { content: JSON.stringify({ ...base.audit.output, edits }) },
          { content: JSON.stringify(base.audit.output) },
        ],
      }),
      'fake',
    ).generateStructured,
    { initial: base.initial },
    undefined,
    [],
    undefined,
    true,
  );
  expect(updated.content.steps[0]?.body).toBe(corrected);
  expect(updated.content.steps[0]?.diagram).toEqual(first.diagram);
  expect(updated.content.steps[1]?.body).toBe(base.initial.output.steps[1]?.body);
  expect(updated.call.promptRef).toMatch(/^tutor\.lesson\.patch@/);
  expect(recordCall.mock.calls.map(([r]) => r.purpose)).toEqual([
    'lesson.audit',
    'lesson.patch',
    'lesson.audit',
  ]);
});

it.each(['ambiguous', 'rejected', 'not-cleared', 'same-field'] as const)(
  'falls back to the full revision and does not publish an unchecked local patch when %s',
  async (reason) => {
    const role = await loadRoleConfig('backend');
    const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
    const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
    const base = await runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(new FakeLLM(), 'fake').generateStructured,
    );
    const original = '两份记录日期一样就可以相互代替。';
    const local = '比较两份记录的字段及采集顺序。';
    const next = '先比较对象编号和采集时间，再决定能否互相补充。';
    base.initial.output.steps[0]!.body = original;
    if (reason === 'ambiguous') base.initial.output.steps[1]!.body = original;
    const corrected = {
      ...base.initial.output,
      steps: base.initial.output.steps.map((step) => ({ ...step, body: next })),
    };
    const response = (output: unknown) => ({ content: JSON.stringify(output) });
    const repeated = reason === 'not-cleared' || reason === 'same-field';
    const edit = (quote: string) => ({
      ...base.audit.output,
      edits: [
        {
          quote,
          ...(reason === 'same-field' && { field: 'step-1.body', severity: 'critical' }),
          instruction:
            reason === 'same-field' && quote === local
              ? '不同时间的数不能直接比较。'
              : '同时核对编号字段、记录时间和相关的其他步骤。',
        },
      ],
    });
    const recordCall = vi.fn();
    const result = await runLesson(
      input,
      { ...ctx, recordCall },
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.patch': [response({ replacements: reason === 'rejected' ? [] : [local] })],
          'lesson.audit': [
            response(edit(original)),
            ...(repeated ? [response(edit(local))] : []),
            response(base.audit.output),
          ],
          'lesson.revise': [response(corrected)],
        }),
        'fake',
      ).generateStructured,
      { initial: base.initial },
      undefined,
      [],
      undefined,
      true,
    );
    expect(result.content.steps[0]?.body).toBe(next);
    expect(result.finalAudit.output.edits).toEqual([]);
    expect(result.revisions.filter((pass) => pass.local)).toHaveLength(repeated ? 1 : 0);
    expect(recordCall.mock.calls.map(([r]) => r.purpose)).toEqual([
      'lesson.audit',
      ...(reason === 'ambiguous' ? [] : ['lesson.patch']),
      ...(repeated ? ['lesson.audit'] : []),
      'lesson.revise',
      'lesson.audit',
    ]);
  },
);

it('gives the patch author explicit narration limits and rejects extra stage cues', async () => {
  const input = prepareLesson(
    await loadRoleConfig('backend'),
    [],
    'backend.cache.invalidation',
    null,
  )!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const fake = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const base = await runLesson(input, ctx, undefined, fake);
  const draft = base.initial.output;
  const quote = '从另一份记录也能看出问题。';
  draft.steps[0]!.narration = quote;
  let constraints;
  const reply = createModelAdapter(
    new FakeLLM({
      'lesson.patch': [
        { content: JSON.stringify({ replacements: ['先比对版本。然后核对时刻。'] }) },
      ],
    }),
    'fake',
  ).generateStructured;
  const attempt = await tryLocalLessonRevision(
    input.materials,
    draft,
    { ...base.audit.output, edits: [{ quote, instruction: '按版本和时刻核验。' }] },
    ctx,
    undefined,
    async (arg) => {
      constraints = JSON.parse(arg.messages[0]!.content).edits[0].narration;
      return reply(arg);
    },
  );
  expect(constraints).toEqual({ sentences: 1, maxLength: 95 });
  expect(attempt).toBeUndefined();
  expect(draft.steps[0]!.narration).toBe(quote);
});

it('blocks unresolved material errors even when every criterion has a teaching step', async () => {
  const input = prepareLesson(await loadRoleConfig('ai_app'), [], 'ai_app.rag.retrieval', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const base = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const issue = {
    quote: base.initial.output.title,
    instruction: '原文把相关当因果。',
    severity: 'critical',
  };
  const wrong = { ...base.audit.output, edits: [issue] };
  const run = async (severity: string, instruction: string) =>
    runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': Array.from({ length: 3 }, () => ({
            content: JSON.stringify({ ...wrong, edits: [{ ...issue, severity, instruction }] }),
          })),
        }),
        'fake',
      ).generateStructured,
      { initial: base.initial },
      undefined,
      [],
      undefined,
      true,
    );
  await expect(run('critical', issue.instruction)).rejects.toBeInstanceOf(LessonQualityError);
  await expect(run('polish', '应补充结论的前提和适用条件。')).rejects.toBeInstanceOf(
    LessonQualityError,
  );
  const styled = await run('polish', '标题语气可以更自然。');
  expect(styled.revisions).toHaveLength(0);
});

it('anchors two independent repairs to their own draft and rechecks the entire course twice', async () => {
  const input = prepareLesson(
    await loadRoleConfig('backend'),
    [],
    'backend.cache.invalidation',
    null,
  )!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const base = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const draft = base.initial.output;
  draft.steps[0]!.body = '条件不充分。只看样本日期。';
  draft.steps[1]!.body = '两组相同。';
  const issue = (field: string, line: number, instruction: string) => ({
    content: JSON.stringify({
      ...base.audit.output,
      edits: [{ quote: '@' + field + '/' + line, field, instruction, severity: 'critical' }],
    }),
  });
  const calls = vi.fn();
  const result = await runLesson(
    input,
    { ...ctx, recordCall: calls },
    undefined,
    createModelAdapter(
      new FakeLLM({
        'lesson.audit': [
          issue('step-1.body', 2, '补充样本范围。'),
          issue('step-2.body', 1, '指明分组依据。'),
          { content: JSON.stringify(base.audit.output) },
        ],
        'lesson.patch': ['先看样本范围。', '两组按地区划分。'].map((value) => ({
          content: JSON.stringify({ replacements: [value] }),
        })),
        'lesson.revise': [],
      }),
      'fake',
    ).generateStructured,
    { initial: base.initial },
    undefined,
    [],
    undefined,
    true,
  );
  expect(calls.mock.calls.map(([c]) => c.purpose)).toEqual([
    'lesson.audit',
    'lesson.patch',
    'lesson.audit',
    'lesson.patch',
    'lesson.audit',
  ]);
  expect(result.content.steps[0]?.body).toBe('条件不充分。先看样本范围。');
  expect(result.content.steps[1]?.body).toBe('两组按地区划分。');
  expect(result.revisions.map((p) => p.reason)).toEqual(['located', 'located']);
  expect(result.audit.output.edits[0]?.quote).toBe('只看样本日期。');
});

it('rejects nonexistent sentence ids or an id attributed to the wrong field', async () => {
  const input = prepareLesson(await loadRoleConfig('ai_app'), [], 'ai_app.rag.retrieval', null)!;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const base = await runLesson(
    input,
    ctx,
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const outputs = ['@step-1.body/999', '@step-2.body/1'].map((quote) => ({
    content: JSON.stringify({
      ...base.audit.output,
      edits: [{ field: 'step-1.body', quote, instruction: '核实。' }],
    }),
  }));
  await expect(
    runLesson(
      input,
      ctx,
      undefined,
      createModelAdapter(new FakeLLM({ 'lesson.audit': outputs }), 'fake').generateStructured,
      { initial: base.initial },
    ),
  ).rejects.toMatchObject({ code: 'invalid_schema' });
});

it('solves the original criteria independently of both author and plan while the author writes', async () => {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const fake = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const seen: string[] = [];
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run: typeof fake = async (arg) => {
    if (arg.purpose === 'lesson.generate' || arg.prompt.id === 'tutor.lesson.independent') {
      seen.push(arg.prompt.id);
      if (arg.prompt.id === 'tutor.lesson.independent')
        expect(JSON.stringify(arg.messages)).not.toMatch(
          /decisionPlan|workedExample|boundaries|draft/,
        );
      if (seen.length === 2) release();
      await barrier;
    }
    if (arg.prompt.id === 'tutor.lesson.audit.independent') {
      const data = JSON.parse(arg.messages[0]!.content);
      expect(data.expectations).toHaveLength(input.materials.criteria.length);
    }
    return fake(arg);
  };
  const result = await runLesson(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    run,
    undefined,
    undefined,
    [],
    undefined,
    true,
    false,
    true,
  );
  expect(result.reference?.call.promptRef).toContain('tutor.lesson.independent@');
  expect(result.audit.call.promptRef).toContain('tutor.lesson.audit.independent@');
}, 1500);

it('never resumes publication or preview from an older whole-draft audit, even mid-chain', async () => {
  const { hasCurrentLessonAudits, hasPublishableReview } = await import('./index');
  const input = prepareLesson(
    await loadRoleConfig('backend'),
    [],
    'backend.cache.invalidation',
    null,
  )!;
  const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
  const ctx = { evalRunId: 'unit', recordCall: vi.fn() };
  const result = await runLesson(input, ctx, undefined, model);
  const old = {
    ...result.audit,
    call: { ...result.audit.call, promptRef: 'tutor.lesson.audit.public-bank@0-1#legacy' },
  };
  const stale = {
    ...result,
    audit: old,
    revisions: [{ draft: result.initial, audit: result.audit }],
  };
  expect(hasCurrentLessonAudits(result)).toBe(true);
  expect(hasCurrentLessonAudits(stale)).toBe(false);
  expect(hasPublishableReview(stale)).toBe(false);
  ctx.recordCall.mockClear();
  const resumed = await runLesson(input, ctx, undefined, model, stale);
  expect(resumed.audit.call.invocationId).not.toBe(result.audit.call.invocationId);
  expect(resumed.revisions).toHaveLength(0);
  expect(ctx.recordCall.mock.calls.map(([row]) => row.purpose)).toContain('lesson.audit');
  expect(hasCurrentLessonAudits(resumed)).toBe(true);
});
