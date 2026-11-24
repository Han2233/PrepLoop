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
import { lessonProgressSchema, prepareLesson, runLesson } from './index';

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
  return { plain, run };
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
      { quote: '分批处理 24 项工作', instruction: '组件标题与本步的判断无关，换成静态说明。' },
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
  const edit = { quote: first!.title, instruction: '删去另讲的分支，只保留本题的判断。' };
  const plan = { type: 'simulation', goal: '调整每批数量，看需要的批数怎样变化。' };
  const revise = (steps: unknown[]) => ({
    content: JSON.stringify({ ...plain.initial.output, steps }),
  });
  const audits = [
    { content: JSON.stringify({ ...plain.audit.output, edits: [edit] }) },
    { content: JSON.stringify(plain.audit.output) },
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
