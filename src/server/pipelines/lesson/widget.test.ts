import { expect, it, vi } from 'vitest';
import { jobProgressSchema } from '../../jobs/types';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM, type FakeScripts } from '../../ai/fake';
import { loadRoleConfig } from '../../content/load-role-config';
import { widgetHtmlLimit } from '../../../lib/lesson-widget';
import {
  sampleWidgetCues,
  sampleWidgetDescription,
  sampleWidgetHtml,
  sampleWidgetNarration,
} from '../../../lib/lesson-widget-sample';
import {
  hasPublishableReview,
  LessonQualityError,
  lessonProgressSchema,
  prepareLesson,
  runLesson,
} from './index';

async function setup() {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const plain = await runLesson(
    input,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(new FakeLLM(), 'fake').generateStructured,
  );
  const plan = { ...plain.plan!.output, visualExperiment: 'widget' };
  const draft = {
    ...plain.initial.output,
    steps: plain.initial.output.steps.map((step, i) =>
      i === 1
        ? {
            ...step,
            narration: sampleWidgetNarration,
            widgetPlan: { type: 'simulation', goal: '调整每批数量，看需要的批数怎样变化。' },
          }
        : step,
    ),
  };
  async function run(scripts: FakeScripts = {}, progress?: unknown) {
    const transport = new FakeLLM({
      'lesson.plan': [{ content: JSON.stringify(plan) }],
      'lesson.generate': [{ content: JSON.stringify(draft) }],
      ...scripts,
    });
    const requests = vi.spyOn(transport, 'complete');
    const recordCall = vi.fn();
    const states: unknown[] = [];
    const outcome = await runLesson(
      input,
      { evalRunId: 'unit', recordCall },
      undefined,
      createModelAdapter(transport, 'fake').generateStructured,
      progress === undefined ? undefined : lessonProgressSchema.parse(progress),
      async (step, state) => {
        jobProgressSchema.parse({ step, state });
        states.push(state);
      },
    );
    return {
      outcome,
      states,
      purposes: recordCall.mock.calls.map(([row]) => row.purpose),
      requests: requests.mock.calls.map(([request]) => request),
    };
  }
  return { plain, run, input, plan, draft };
}

const widgetReply = (html: string) => ({
  content: JSON.stringify({ html, description: sampleWidgetDescription, cues: sampleWidgetCues }),
});

it('generates the planned widget in a separate call, reviews it and publishes it on its step', async () => {
  const { run } = await setup();
  const { outcome, purposes, requests, states } = await run();
  expect(purposes).toEqual(['lesson.plan', 'lesson.generate', 'lesson.widget', 'lesson.audit']);
  const step = outcome.content.steps[1]!;
  expect(step).not.toHaveProperty('widgetPlan');
  expect(step.widget).toMatchObject({
    html: sampleWidgetHtml,
    description: sampleWidgetDescription,
    cues: sampleWidgetCues,
    model: 'fake',
    config: { state: { batch: 5 } },
  });
  expect(step.widget?.promptRef).toMatch(/^tutor\.lesson\.widget@1#/);
  expect(outcome.content.steps[0]).not.toHaveProperty('widget');
  // The reviewer reads the widget's declared configuration and initial state, not its code.
  const audit = requests.find((r) => r.purpose === 'lesson.audit')!;
  const message = JSON.parse(audit.messages.at(-1)!.content as string);
  expect(message.widgets['step-2.widget']).toMatchObject({
    initialState: { batch: 5 },
    summary: '每批 5 项时，24 项工作要分 5 批，最后一批 4 项。',
  });
  expect(message.fieldNames).toContain('step-2.widget');
  expect(JSON.stringify(message)).not.toContain('PrepLoop.register');
  // The widget is checkpointed, so a resumed job reviews the same widget instead of rewriting it.
  const saved = states.find(
    (s) => (s as { widget?: unknown }).widget && !('audit' in (s as object)),
  );
  const resumed = await run({}, saved);
  expect(resumed.purposes).toEqual(['lesson.audit']);
  expect(resumed.outcome.content.steps[1]!.widget?.html).toBe(sampleWidgetHtml);
});

it('keeps the step static when the widget fails its checks, and still publishes', async () => {
  const { run } = await setup();
  for (const [html, reason] of [
    [
      sampleWidgetHtml.replace('<body>', '<body><img src="https://example.com/x.png" alt="">'),
      'external',
    ],
    [
      sampleWidgetHtml.replace('</body>', '<script>window.open("/x");</script></body>'),
      'navigation',
    ],
    [
      sampleWidgetHtml.replace('</body>', '<!--' + 'x'.repeat(widgetHtmlLimit) + '--></body>'),
      'too_long',
    ],
    [sampleWidgetHtml.replace(/<script type="application\/json"[\s\S]*?<\/script>/, ''), 'config'],
  ] as const) {
    const { outcome, purposes } = await run({ 'lesson.widget': [widgetReply(html)] });
    expect(outcome.widget).toMatchObject({ rejected: reason });
    // The checkpoint says which part failed, so a rejected widget can be diagnosed later.
    if (reason === 'config') expect(outcome.widget).toMatchObject({ detail: 'no config block' });
    expect(outcome.content.steps.every((step) => !step.widget)).toBe(true);
    expect(purposes).toEqual(['lesson.plan', 'lesson.generate', 'lesson.widget', 'lesson.audit']);
  }
});

it('falls back to the static step when the widget call itself fails', async () => {
  const { run } = await setup();
  const { outcome } = await run({ 'lesson.widget': [{ fail: true }, { fail: true }] });
  expect(outcome.widget).toEqual({ rejected: 'generation_failed' });
  expect(outcome.content.steps.every((step) => !step.widget)).toBe(true);
});

it('drops a widget the reviewer objects to without revising the teaching text', async () => {
  const { plain, run } = await setup();
  const audit = {
    ...plain.audit.output,
    edits: [
      {
        related: [],
        verify: '核对演示主题。',
        quote: '分批处理 24 项工作',
        instruction: '组件标题与本步的判断无关，换成静态说明。',
      },
    ],
  };
  const { outcome, purposes } = await run({
    'lesson.audit': [{ content: JSON.stringify(audit) }],
  });
  expect(purposes).toEqual(['lesson.plan', 'lesson.generate', 'lesson.widget', 'lesson.audit']);
  expect(outcome.content.steps.every((step) => !step.widget)).toBe(true);
  expect(outcome.content.reviewNotes).toBeUndefined();
});

it('ignores widget requests unless the lesson plan selected a widget', async () => {
  const { plain } = await setup();
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(role, [], 'backend.cache.invalidation', null)!;
  const draft = {
    ...plain.initial.output,
    steps: plain.initial.output.steps.map((step, i) =>
      i === 1 ? { ...step, widgetPlan: { type: 'walkthrough', goal: '逐步查看。' } } : step,
    ),
  };
  const recordCall = vi.fn();
  // The author may not ask for a widget the plan did not choose; the retry returns a plain draft.
  const outcome = await runLesson(
    input,
    { evalRunId: 'unit', recordCall },
    undefined,
    createModelAdapter(
      new FakeLLM({
        'lesson.generate': [
          { content: JSON.stringify(draft) },
          { content: JSON.stringify(plain.initial.output) },
        ],
      }),
      'fake',
    ).generateStructured,
  );
  expect(recordCall.mock.calls.map(([row]) => row.purpose)).not.toContain('lesson.widget');
  expect(outcome.content.steps.every((step) => !step.widget)).toBe(true);
});

it('leaves the widget out when a revision moves its plan to another step', async () => {
  const { plain, run } = await setup();
  const [first, second] = plain.initial.output.steps;
  const edit = {
    related: [],
    verify: '核对分支与当前主题是否相符。',
    quote: first!.title,
    instruction: '删去另讲的分支，只保留本题的判断。',
  };
  const plan = { type: 'simulation', goal: '调整每批数量，看需要的批数怎样变化。' };
  const revise = (steps: unknown[]) => ({
    content: JSON.stringify({ ...plain.initial.output, steps }),
  });
  const audits = [
    { content: JSON.stringify({ ...plain.audit.output, edits: [edit] }) },
    {
      content: JSON.stringify({
        ...plain.audit.output,
        rechecks: [
          {
            prior: 1,
            outcome: 'resolved',
            line: 'step-1.body/1',
            edit: null,
            reason: '已按本题范围核实。',
          },
        ],
      }),
    },
  ];
  const draft = (steps: unknown[]) => ({
    'lesson.generate': [
      {
        content: JSON.stringify({
          ...plain.initial.output,
          steps: [first, { ...second, narration: sampleWidgetNarration, widgetPlan: plan }],
        }),
      },
    ],
    'lesson.revise': [revise(steps)],
    'lesson.audit': audits,
  });

  // The reviser deleted the widget's step and carried the plan over to the first one.
  const moved = await run(draft([{ ...first, widgetPlan: plan }, second]));
  expect(moved.purposes.filter((p) => p === 'lesson.audit')).toHaveLength(2);
  const reaudit = moved.requests.filter((r) => r.purpose === 'lesson.audit')[1]!;
  expect(JSON.parse(reaudit.messages.at(-1)!.content as string).widgets).toBeUndefined();
  expect(moved.outcome.content.steps.every((step) => !step.widget)).toBe(true);

  // A retitled step in the same place keeps the widget written for it.
  const retitled = await run(
    draft([
      first,
      { ...second, title: '换一种说法的标题', narration: sampleWidgetNarration, widgetPlan: plan },
    ]),
  );
  expect(retitled.outcome.content.steps[1]!.widget?.html).toBe(sampleWidgetHtml);

  // A reworded plan on the same step keeps the widget and sends it to the re-review.
  const reworded = await run(
    draft([
      first,
      {
        ...second,
        narration: sampleWidgetNarration,
        widgetPlan: { ...plan, goal: plan.goal + '再看最后一批不满时的情况。' },
      },
    ]),
  );
  const rereview = reworded.requests.filter((r) => r.purpose === 'lesson.audit')[1]!;
  expect(JSON.parse(rereview.messages.at(-1)!.content as string).widgets).toHaveProperty(
    'step-2.widget',
  );
  expect(reworded.outcome.content.steps[1]!.widget?.html).toBe(sampleWidgetHtml);
});

const writeWidget = 'tutor.lesson.widget';
const checkText = 'tutor.lesson.audit';
const checkWidget = 'tutor.lesson.audit.widget';

async function parallelLesson(requiresWidget = false) {
  const { input, plan, draft } = await setup();
  const prompts: string[] = [];
  const model = createModelAdapter(
    new FakeLLM({
      'lesson.plan': [{ content: JSON.stringify({ ...plan, requiresWidget }) }],
      'lesson.generate': [{ content: JSON.stringify(draft) }],
    }),
    'fake',
  ).generateStructured;
  const mismatch = { matches: false, reason: '说明中的总数和初始值冲突。' };
  const rejectWidget = createModelAdapter(
    new FakeLLM({
      'lesson.audit': [{ content: JSON.stringify(mismatch) }],
    }),
    'fake',
  ).generateStructured;

  type Saved = ReturnType<typeof lessonProgressSchema.parse>;
  let latest: Saved | undefined;
  const run = ({
    signal,
    block,
    reject = false,
    afterSave,
  }: {
    signal?: AbortSignal;
    block?: (id: string) => Promise<void>;
    reject?: boolean;
    afterSave?: (state: Saved, step: string) => void;
  } = {}) => {
    const generate: typeof model = async (request) => {
      const id = request.prompt.id;
      prompts.push(id);
      await block?.(id);
      request.signal?.throwIfAborted();
      return reject && id === checkWidget ? rejectWidget(request) : model(request);
    };
    return runLesson(
      input,
      { evalRunId: 'unit', recordCall: vi.fn() },
      signal,
      generate,
      latest,
      async (step, state) => {
        if (!('initial' in state)) return;
        const saved = jobProgressSchema.parse({ step, state: JSON.parse(JSON.stringify(state)) });
        latest = lessonProgressSchema.parse(saved.state);
        afterSave?.(latest, step);
      },
      [],
      undefined,
      true,
    );
  };
  return { prompts, run, saved: () => latest, mismatch };
}

it('runs widget generation and the text audit concurrently, then checks the combined result once', async () => {
  const { run, prompts } = await parallelLesson();
  const started = new Set<string>();
  const gate = Promise.withResolvers<void>();
  const result = await run({
    block: async (id) => {
      if (id !== writeWidget && id !== checkText) return;
      started.add(id);
      if (started.size === 2) gate.resolve();
      await gate.promise;
    },
  });
  expect(prompts.slice(-3, -1).sort()).toEqual([checkText, writeWidget]);
  expect(prompts.at(-1)).toBe(checkWidget);
  expect(result.widgetReview).toMatchObject({
    draftId: result.call.invocationId,
    output: { matches: true },
  });
  expect(result.content.steps[1]?.widget?.html).toBe(sampleWidgetHtml);
});

it.each([writeWidget, checkText])(
  'resumes only %s after a timeout while its peer has been saved',
  async (stalled) => {
    const { run, prompts, saved } = await parallelLesson(true);
    const deadline = new AbortController();
    const late = Promise.withResolvers<void>();
    const waitingForWidget = stalled === writeWidget;
    await expect(
      run({
        signal: deadline.signal,
        block: async (id) => {
          if (id === stalled) await late.promise;
        },
        afterSave: (state) => {
          if (!(waitingForWidget ? state.audit : state.widget)) return;
          deadline.abort(new DOMException('worker deadline', 'TimeoutError'));
          late.resolve();
        },
      }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    const checkpoint = saved()!;
    expect(checkpoint.detached).toBe(true);
    expect(Boolean(checkpoint.audit)).toBe(waitingForWidget);
    expect(Boolean(checkpoint.widget)).toBe(!waitingForWidget);
    expect(checkpoint.widgetReview).toBeUndefined();
    prompts.length = 0;
    const result = await run();
    expect(prompts).toEqual([stalled, checkWidget]);
    if (waitingForWidget) expect(result.audit).toEqual(checkpoint.audit);
    else expect(result.widget).toEqual(checkpoint.widget);
    expect(result.content.steps[1]?.widget?.html).toBe(sampleWidgetHtml);
  },
);

it('publishes the checked text without a mismatched optional widget but blocks a required one', async () => {
  const optional = await parallelLesson();
  const result = await optional.run({ reject: true });
  expect(result.widgetReview?.output).toEqual(optional.mismatch);
  expect(result.content.steps.every((step) => !step.widget)).toBe(true);
  expect(result.content.steps[1]?.body).toBe(result.initial.output.steps[1]?.body);
  const required = await parallelLesson(true);
  const steps: string[] = [];
  await expect(
    required.run({ reject: true, afterSave: (_, step) => steps.push(step) }),
  ).rejects.toBeInstanceOf(LessonQualityError);
  expect(steps.at(-1)).toBe('review_failed');
  expect(required.saved()?.widgetReview?.output).toEqual(required.mismatch);
  expect(hasPublishableReview(required.saved()!)).toBe(false);
});

it('publishes the exact approved widget without repeating any model call after a post-save crash', async () => {
  const { run, prompts, saved } = await parallelLesson(true);
  await expect(
    run({
      afterSave: (state) => {
        if (state.widgetReview) throw new Error('stopped after saving');
      },
    }),
  ).rejects.toThrow('stopped after saving');
  const checkpoint = saved()!;
  expect(checkpoint.widgetReview?.output.matches).toBe(true);
  prompts.length = 0;
  const result = await run();
  expect(prompts).toEqual([]);
  expect(result.widgetReview).toEqual(checkpoint.widgetReview);
  expect(result.widget).toEqual(checkpoint.widget);
  expect(result.content.steps[1]?.widget?.html).toBe(sampleWidgetHtml);
});

it('retries only the final consistency check when it times out, even for an optional widget', async () => {
  const { run, prompts, saved } = await parallelLesson();
  const deadline = new AbortController();
  await expect(
    run({
      signal: deadline.signal,
      block: async (id) => {
        if (id === checkWidget) deadline.abort(new DOMException('deadline', 'TimeoutError'));
      },
    }),
  ).rejects.toMatchObject({ name: 'TimeoutError' });
  expect(saved()?.audit).toBeDefined();
  expect(saved()?.widget).toHaveProperty('widget');
  expect(saved()?.widgetReview).toBeUndefined();
  prompts.length = 0;
  const result = await run();
  expect(prompts).toEqual([checkWidget]);
  expect(result.content.steps[1]?.widget?.html).toBe(sampleWidgetHtml);
});

it('does not carry a positive widget assessment over from a different draft', async () => {
  const { run, prompts, saved } = await parallelLesson(true);
  const result = await run();
  const earlierReview = saved()!.widgetReview!;
  expect(earlierReview.output.matches).toBe(true);
  earlierReview.draftId = result.audit.call.invocationId;
  prompts.length = 0;
  await expect(run({ reject: true })).rejects.toBeInstanceOf(LessonQualityError);
  expect(prompts).toEqual([checkWidget]);
  expect(saved()?.widgetReview).toMatchObject({
    draftId: result.call.invocationId,
    output: { matches: false },
  });
});
