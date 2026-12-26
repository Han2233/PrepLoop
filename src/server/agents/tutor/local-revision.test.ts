import { expect, it, vi } from 'vitest';
import { ModelCallError } from '../../ai/types';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import type { LessonMaterials } from './index';
import type { JudgmentPlan } from './judgment';
import { tryLocalLessonRevision } from './local-revision';
import type { LessonAudit, LessonDraft } from './schema';

const materials: LessonMaterials = {
  role: '电商运营',
  skill: '实验结论',
  criteria: ['区分样本差异与策略效果'],
  passages: [],
  requirements: [],
  feedback: null,
};

const draft: LessonDraft = {
  title: '一次商品排序实验',
  objectives: materials.criteria,
  practice: [],
  steps: [
    {
      title: '先看样本',
      body: '选择所有老用户。然后切换推荐策略。对比首屏点击率。',
      narration: '点击率提高了。可以归功于新排序。',
      focus: ['sample', 'result'],
      diagram: {
        kind: 'flow',
        direction: 'right',
        nodes: [
          { id: 'sample', label: '老客组' },
          { id: 'result', label: '已证明' },
        ],
        edges: [{ from: 'sample', to: 'result', label: '对照' }],
        caption: '样本选择是任意的。',
      },
      sourceNumbers: [],
    },
    {
      title: '再看观测窗口',
      body: '观察期要固定。',
      narration: '要在相同时间段统计。',
      sourceNumbers: [],
    },
  ],
};

const edit = (quote: string, field?: string) => ({
  quote,
  instruction: '补齐比较的条件。',
  ...(field && { field }),
});
const checks = [{ criterion: 1, task: 'step-1', evidence: '区分了样本和策略。' }];
const plan: JudgmentPlan = {
  judgment: '哪些指标可以对比',
  demonstration: '运用同样的样本',
  reason: '只看示范',
  variation: null,
  visualExperiment: 'widget',
};

function attempt(
  edits: LessonAudit['edits'],
  replacements: string[],
  source = draft,
  goal?: JudgmentPlan,
) {
  const recordCall = vi.fn();
  const engine = createModelAdapter(
    new FakeLLM({
      'lesson.patch': [{ content: JSON.stringify({ replacements }) }],
    }),
    'fake',
  );
  const result = tryLocalLessonRevision(
    materials,
    source,
    { checks, edits },
    { evalRunId: 'unit', recordCall },
    undefined,
    engine.generateStructured,
    goal,
  );
  return { result, recordCall };
}

it('applies a batch against the original offsets and keeps the rest of a widget course intact', async () => {
  const source = structuredClone(draft);
  source.steps[1]!.widgetPlan = { type: 'simulation', goal: '调节时间窗口' };
  const before = structuredClone(source);
  const { result, recordCall } = attempt(
    [
      edit('首屏点击率'),
      edit('所有老用户'),
      edit('可以归功于新排序。'),
      edit('已证明'),
      edit('样本选择是任意的。'),
    ],
    [
      '同期的点击率',
      '随机分组的同批用户',
      '还要排除两组构成差异。',
      '待核实',
      '样本须按统一口径抽取。',
    ],
    source,
    plan,
  );
  const patched = (await result)?.output;
  expect(recordCall).toHaveBeenCalledTimes(1);
  expect(patched?.steps[0]).toMatchObject({
    body: '选择随机分组的同批用户。然后切换推荐策略。对比同期的点击率。',
    narration: '点击率提高了。还要排除两组构成差异。',
    diagram: {
      caption: '样本须按统一口径抽取。',
      nodes: [
        { id: 'sample', label: '老客组' },
        { id: 'result', label: '待核实' },
      ],
    },
    focus: ['sample', 'result'],
  });
  expect(patched?.steps[1]).toEqual(before.steps[1]);
  expect(source).toEqual(before);
});

it('uses a checked field to disambiguate and merges instructions on the same span', async () => {
  const source = structuredClone(draft);
  source.steps[1]!.body = '对比首屏点击率。';
  const target = edit('首屏点击率', 'step-1.body');
  const { result } = attempt(
    [target, { ...target, instruction: '明确统一观察期。' }],
    ['同一天的点击率'],
    source,
  );
  const changed = (await result)?.output;
  expect(changed?.steps[0]?.body).toContain('同一天的点击率');
  expect(changed?.steps[1]).toEqual(source.steps[1]);
});

it('edits a sequence message without changing its endpoints or the spoken cue', async () => {
  const source = structuredClone(draft);
  const step = source.steps[0]!;
  step.focus = [1];
  step.diagram = {
    kind: 'sequence',
    participants: [
      { id: 'author', label: '作者' },
      { id: 'reader', label: '读者' },
    ],
    messages: [{ from: 'author', to: 'reader', text: '立即触达' }],
    caption: '消息路径',
  };
  const { result } = attempt([edit('立即触达', 'step-1.diagram')], ['提交发送'], source);
  expect((await result)?.output.steps[0]).toMatchObject({
    focus: [1],
    diagram: { messages: [{ from: 'author', to: 'reader', text: '提交发送' }] },
  });
});

it('declines ambiguous, overlapping, misplaced or unsupported requests before any call', async () => {
  const source = structuredClone(draft);
  source.steps[1]!.widgetPlan = { type: 'simulation', goal: '观察期调整' };
  source.steps[0]!.body += '老客组。重复重复。';
  for (const edits of [
    [edit('老客组')],
    [edit('首屏点击率'), edit('对比首屏')],
    [edit('重复', 'step-1.body')],
    [edit('已证明', 'step-1.narration')],
    [edit('sample', 'step-1.diagram')],
    [edit('观察期要固定。')],
  ]) {
    const { result, recordCall } = attempt(edits, ['试改'], source, plan);
    expect(await result).toBeUndefined();
    expect(recordCall).not.toHaveBeenCalled();
  }
});

it('validates the whole batch before accepting any changed text', async () => {
  const before = structuredClone(draft);
  for (const replacements of [
    ['改用分组'],
    ['改用分组', '老客组'],
    ['改用分组', '已证明'],
    ['改用分组', '字'.repeat(41)],
  ]) {
    const { result } = attempt([edit('所有老用户'), edit('已证明')], replacements);
    expect(await result).toBeUndefined();
  }
  expect(draft).toEqual(before);
});

it('widens the revision when another required teaching surface has no anchored change', async () => {
  const one = {
    ...edit('可以归功于新排序。', 'step-1.narration'),
    instruction: '改为仍需核实，同步修正正文和流程图的结论。',
  };
  const { result, recordCall } = attempt([one], ['还要核实。'], draft);
  expect(await result).toBeUndefined();
  expect(recordCall).not.toHaveBeenCalled();
  const all = attempt(
    [one, edit('对比首屏点击率。', 'step-1.body'), edit('已证明', 'step-1.diagram')],
    ['还要核实。', '比较时要控制样本。', '待核实'],
    draft,
  );
  expect((await all.result)?.output.steps[0]?.narration).toContain('还要核实');
});

it('does not silently drop a required edit when a linked surface precedes the verb', async () => {
  for (const instruction of [
    '口播 step-1.narration/2 与图注同步。',
    '同步修改口播 step-1.narration/2 和图注。',
    '口播第1句和第2句一并修正。',
  ]) {
    const { result, recordCall } = attempt(
      [{ ...edit('选择所有老用户。', 'step-1.body'), instruction }],
      ['抽取同批用户。'],
    );
    expect(await result).toBeUndefined();
    expect(recordCall).not.toHaveBeenCalled();
  }
});

it('binds each requested sentence and diagram label, and rejects a partial replacement set', async () => {
  const issue = {
    ...edit('选择所有老用户。', 'step-1.body'),
    related: ['step-1.narration/1', 'step-1.narration/2', 'step-1.diagram/2', 'step-1.caption/1'],
  };
  const updates = [
    '抽取同批用户。',
    '首屏点击率上涨。',
    '还要对照分组条件。',
    '待核实',
    '两组要按相同规则选人。',
  ];
  const changed = await attempt([issue], updates).result;
  expect(changed?.output.steps[0]).toMatchObject({
    narration: '首屏点击率上涨。还要对照分组条件。',
    diagram: { caption: updates[4], nodes: [{ id: 'sample' }, { label: updates[3] }] },
  });
  expect(await attempt([issue], updates.slice(1)).result).toBeUndefined();
  for (const line of ['step-1.narration/3', 'step-1.diagram/4', '__proto__', 'step-0.body/1']) {
    const { result, recordCall } = attempt([{ ...issue, related: [line] }], updates);
    expect(await result).toBeUndefined();
    expect(recordCall).not.toHaveBeenCalled();
  }
});

it('checks legacy sentence numbers even when an edit already covers the same field', async () => {
  const issue = {
    ...edit('可以归功于新排序。', 'step-1.narration'),
    instruction: '核实 step-1.narration/1 的说法，同步改好。',
  };
  const { recordCall, result } = attempt([issue], ['不确定。']);
  expect(await result).toBeUndefined();
  expect(recordCall).not.toHaveBeenCalled();
});

it.each([401, 402, 403])(
  'never falls back to rewriting after credential failure %s',
  async (status) => {
    const cause = new ModelCallError('provider_error', status);
    await expect(
      tryLocalLessonRevision(
        materials,
        draft,
        { checks, edits: [edit('所有老用户')] },
        { evalRunId: 'trial', recordCall: vi.fn() },
        undefined,
        async () => {
          throw cause;
        },
      ),
    ).rejects.toBe(cause);
  },
);
