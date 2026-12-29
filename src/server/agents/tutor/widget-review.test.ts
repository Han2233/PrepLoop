import { expect, it, vi } from 'vitest';
import type { LessonWidget } from '../../../lib/lesson-widget';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import type { LessonMaterials } from './index';
import type { LessonDraft } from './schema';
import { reviewWidget, widgetReviewSchema } from './widget-review';

const materials: LessonMaterials = {
  role: '互联网运营',
  skill: '核对占比',
  criteria: ['明确统计分母'],
  requirements: ['同一时段'],
  passages: [{ number: 1, title: '有效样本', text: '按有效样本数计算占比。' }],
  feedback: null,
};
const draft: LessonDraft = {
  title: '样本占比',
  objectives: ['核对分子与分母'],
  practice: [],
  steps: [
    {
      title: '数样本',
      body: '共有十份有效样本。',
      narration: '先确认样本范围。',
      sourceNumbers: [1],
    },
    {
      title: '算占比',
      body: '合格两份，占比两成。',
      narration: '先看合格数量。算出占比。',
      sourceNumbers: [1],
      diagram: {
        kind: 'flow',
        direction: 'right',
        nodes: [
          { id: 'a', label: '合格两份', role: 'event' },
          { id: 'b', label: '占比两成', role: 'outcome' },
        ],
        edges: [{ from: 'a', to: 'b', label: '除以十份' }],
        caption: '用合格份数除以总份数。',
      },
      widgetPlan: { type: 'simulation', goal: '调整合格数，观察占比变化。' },
    },
  ],
};
const widget: LessonWidget = {
  html: '<script>SECRET_WIDGET_SOURCE</script>',
  description: '拖动滑块调整合格数。',
  config: {
    type: 'simulation',
    title: '样本占比',
    state: { count: 2, total: 10 },
    summary: '占比四成。',
    targets: [{ id: 'count', label: '合格数量' }],
  },
  cues: [{ action: 'highlight', target: 'count' }, null],
  promptRef: 'source-identifier',
  model: 'fake',
};

it('audits the final visible widget against the lesson without forwarding executable source', async () => {
  const rejected = { matches: false, reason: '初始值为 2/10，应为两成，组件显示四成。' };
  const fake = new FakeLLM({ 'lesson.audit': [{ content: JSON.stringify(rejected) }] });
  const spy = vi.spyOn(fake, 'complete');
  const recordCall = vi.fn();
  const result = await reviewWidget(
    materials,
    draft,
    1,
    widget,
    { evalRunId: 'unit', recordCall },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(result.output).toEqual(rejected);
  expect(recordCall).toHaveBeenCalledWith(
    expect.objectContaining({ purpose: 'lesson.audit', invocationId: result.invocationId }),
  );
  const request = spy.mock.calls[0]![0];
  expect(request.params).toMatchObject({ thinking: 'enabled', reasoningEffort: 'high' });
  const payload = request.messages[0]!.content;
  expect(payload).not.toContain('SECRET_WIDGET_SOURCE');
  expect(payload).not.toContain(widget.promptRef);
  expect(JSON.parse(payload)).toMatchObject({
    materials: { passages: materials.passages },
    stepNumber: 2,
    step: {
      body: draft.steps[1]!.body,
      diagram: draft.steps[1]!.diagram,
      widgetPlan: draft.steps[1]!.widgetPlan,
    },
    narration: [
      { text: '先看合格数量。', cue: widget.cues[0] },
      { text: '算出占比。', cue: null },
    ],
    widget: { config: widget.config, description: widget.description },
  });
});

it('requires a bounded explanation, supports the offline adapter and fails closed on missing steps', async () => {
  expect(widgetReviewSchema.safeParse({ matches: true, reason: ' ' }).success).toBe(false);
  expect(widgetReviewSchema.safeParse({ matches: false, reason: 'x'.repeat(401) }).success).toBe(
    false,
  );
  const run = (index: number) =>
    reviewWidget(
      materials,
      draft,
      index,
      widget,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(new FakeLLM(), 'fake').generateStructured,
    );
  expect((await run(1)).output.matches).toBe(true);
  await expect(run(3)).rejects.toThrow();
});
