import { describe, expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import type { RoleArchetype } from '../../../lib/role-archetype';
import {
  applySanityPatches,
  budgetSimulatorSchema,
  composeV2Lesson,
  gradeSpeakBack,
  interactiveComposeOutputSchema,
  pipelineProbeSimulatorSchema,
  sanityCheckV2Lesson,
  type ComposedV2Draft,
} from './compose-v2';

const ctx = { evalRunId: 'compose-v2-test', recordCall: vi.fn() };

describe('composeV2Lesson', () => {
  const cases: Array<{
    archetype: RoleArchetype;
    topic: string;
    expectedKind: 'interleaving' | 'pipeline_probe' | 'budget_sim';
  }> = [
    { archetype: 'engineering', topic: '并发写冲突处理', expectedKind: 'interleaving' },
    { archetype: 'ai_data', topic: '多阶段检索召回归因', expectedKind: 'pipeline_probe' },
    { archetype: 'product_ops', topic: '大促补贴与 ROI 权衡', expectedKind: 'budget_sim' },
    { archetype: 'design_general', topic: '跨团队版本范围裁剪', expectedKind: 'budget_sim' },
  ];

  it.each(cases)(
    'composes interactive lesson for $archetype with $expectedKind simulator',
    async ({ archetype, topic, expectedKind }) => {
      const llm = new FakeLLM();
      const complete = vi.spyOn(llm, 'complete');
      const adapter = createModelAdapter(llm, 'fake');

      const result = await composeV2Lesson(
        {
          topic,
          roleArchetype: archetype,
          format: 'interactive',
          passages: [{ number: 1, title: '参考资料', text: '这是一段通用参考说明。' }],
        },
        ctx,
        undefined,
        adapter.generateStructured,
      );

      expect(complete).toHaveBeenCalledTimes(1);
      expect(complete.mock.calls[0]![0].purpose).toBe('lesson.compose');
      expect(complete.mock.calls[0]![0].params).toEqual({
        thinking: 'enabled',
        reasoningEffort: 'low',
        responseFormat: 'json_object',
      });

      const draft = result.output as ComposedV2Draft;
      expect(draft.pitch60s).toContain(topic);
      expect(draft.steps.length).toBeGreaterThanOrEqual(2);
      expect(draft.steps.length).toBeLessThanOrEqual(3);
      expect(draft.interviewTraps.length).toBeGreaterThanOrEqual(2);
      expect(draft.speakBackDrill.keySignals.length).toBeGreaterThanOrEqual(2);

      const simulatorStep = draft.steps.find((s) => s.diagram !== undefined);
      expect(simulatorStep?.diagram?.kind).toBe(expectedKind);
    },
  );

  it('composes a single-step drill_card without simulators for fast fallback', async () => {
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    const result = await composeV2Lesson(
      {
        topic: '增长实验护栏指标',
        roleArchetype: 'product_ops',
        format: 'drill_card',
        passages: [],
      },
      ctx,
      undefined,
      adapter.generateStructured,
    );

    expect(result.output.steps).toHaveLength(1);
    expect('diagram' in result.output.steps[0]!).toBe(false);
    expect(result.output.pitch60s).toContain('增长实验护栏指标');
    expect(result.output.interviewTraps.length).toBeGreaterThanOrEqual(2);
    expect(result.output.speakBackDrill.keySignals.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces structural invariants on simulator schemas and interactive outputs', () => {
    expect(
      budgetSimulatorSchema.safeParse({
        kind: 'budget_sim',
        title: '预算权衡',
        controls: [{ id: 'c1', label: '档位', min: 1, max: 5, step: 1, defaultValue: 2 }],
        metrics: [
          {
            id: 'm1',
            label: '效果',
            formula: { op: 'linear', base: 10, terms: [{ controlId: 'missing', weight: 1 }] },
          },
        ],
        takeaway: '说明权衡。',
      }).success,
    ).toBe(false);

    expect(
      pipelineProbeSimulatorSchema.safeParse({
        kind: 'pipeline_probe',
        title: '链路排障',
        stages: [
          { id: 's1', label: '入口', role: '接收' },
          { id: 's2', label: '出口', role: '输出' },
        ],
        scenarios: [
          {
            id: 'sc1',
            label: '异常',
            symptom: '无结果',
            culpritStageId: 'nonexistent',
            diagnosis: '定位错误',
            hops: [
              { stageId: 's1', status: 'ok', input: 'a', output: 'b' },
              { stageId: 's2', status: 'dropped', input: 'b', output: '' },
            ],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      interactiveComposeOutputSchema.safeParse({
        title: '无图课程',
        objectives: ['目标'],
        pitch60s: '开场结论。',
        steps: [
          { title: '步骤一', body: '内容一', narration: '口播一', sourceNumbers: [] },
          { title: '步骤二', body: '内容二', narration: '口播二', sourceNumbers: [] },
        ],
        interviewTraps: [
          { trapQuestion: 'q1', weakAnswer: 'w1', strongAnswer: 's1', why: 'y1' },
          { trapQuestion: 'q2', weakAnswer: 'w2', strongAnswer: 's2', why: 'y2' },
        ],
        speakBackDrill: {
          prompt: '请复述。',
          keySignals: ['要点一', '要点二'],
          sampleStrongAnswer: '示范回答。',
        },
      }).success,
    ).toBe(false);
  });
});

describe('sanityCheckV2Lesson & applySanityPatches', () => {
  it('returns pass offline and applies inline patches when verdict is patched', async () => {
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    const input = {
      topic: '服务限流降级',
      roleArchetype: 'engineering' as const,
      format: 'interactive' as const,
      passages: [],
    };
    const composed = await composeV2Lesson(input, ctx, undefined, adapter.generateStructured);
    const passResult = await sanityCheckV2Lesson(
      input,
      composed.output,
      ctx,
      undefined,
      adapter.generateStructured,
    );
    expect(passResult.output).toEqual({ verdict: 'pass' });

    const patchedLlm = new FakeLLM({
      'lesson.sanity': [
        {
          content: JSON.stringify({
            verdict: 'patched',
            patches: {
              pitch60s: '修正后的 60 秒口述框架。',
              stepBodies: [{ stepIndex: 1, body: '修正后的第二步正文。', narration: '修正口播。' }],
              trapFixes: [{ index: 0, strongAnswer: '修正后的强答。', why: '修正后的理由。' }],
            },
          }),
        },
      ],
    });
    const patchedResult = await sanityCheckV2Lesson(
      input,
      composed.output,
      ctx,
      undefined,
      createModelAdapter(patchedLlm, 'fake').generateStructured,
    );
    const updated = applySanityPatches(composed.output, patchedResult.output);
    expect(updated.pitch60s).toBe('修正后的 60 秒口述框架。');
    expect(updated.steps[1]!.body).toBe('修正后的第二步正文。');
    expect(updated.steps[1]!.narration).toBe('修正口播。');
    expect(updated.interviewTraps[0]!.strongAnswer).toBe('修正后的强答。');
    expect(composed.output.pitch60s).not.toBe('修正后的 60 秒口述框架。');
  });
});

describe('gradeSpeakBack', () => {
  it('grades learner speak-back with uncapped low-effort thinking', async () => {
    const llm = new FakeLLM();
    const complete = vi.spyOn(llm, 'complete');
    const adapter = createModelAdapter(llm, 'fake');

    const result = await gradeSpeakBack(
      {
        topic: '大促补贴与 ROI 权衡',
        roleArchetype: 'product_ops',
        prompt: '请用 60 秒讲清补贴策略的指标权衡。',
        keySignals: ['明确主指标与护栏指标', '说明异常时的止损回滚条件'],
        sampleStrongAnswer: '先看转化与 ROI 双指标，触发亏损阈值立即收紧门槛。',
        answer: '我会先明确主指标与护栏指标，把转化率和 ROI 放在一起评估。',
      },
      ctx,
      undefined,
      adapter.generateStructured,
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0].purpose).toBe('lesson.speak_back_check');
    expect(complete.mock.calls[0]![0].params).toEqual({
      thinking: 'enabled',
      reasoningEffort: 'low',
      responseFormat: 'json_object',
    });
    expect(result.output.hitSignals).toContain('明确主指标与护栏指标');
    expect(result.output.missedSignals).toContain('说明异常时的止损回滚条件');
    expect(result.output.polishTip.length).toBeGreaterThan(0);
  });
});
