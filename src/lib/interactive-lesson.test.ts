import { expect, it } from 'vitest';
import { diagramSchema } from './lesson';
import {
  budgetSimDefaults,
  capacityMaximum,
  capacityTrace,
  checkV2DiagramCoherence,
  evaluateBudgetSim,
  evaluateInterleaving,
  evaluatePipelineProbeGuess,
  eventTrace,
  type BudgetSimDiagram,
  type CapacityDiagram,
  type EventOrderDiagram,
  type InterleavingDiagram,
  type PipelineProbeDiagram,
} from './interactive-lesson';

const capacity: CapacityDiagram = {
  kind: 'capacity',
  unit: '份',
  period: '班次',
  arrivals: [6, 1, 3],
  capacity: 2,
  queueLimit: 2,
  caption: '试着改变每班处理量。',
};
const order: EventOrderDiagram = {
  kind: 'event_order',
  slots: [
    { id: 'source', label: '登记表', initial: '周一' },
    { id: 'copy', label: '通知稿', initial: '待填' },
  ],
  events: [
    { op: 'set', label: '改登记表', target: 'source', value: '周五' },
    { op: 'copy', label: '抄到通知稿', target: 'copy', source: 'source' },
  ],
  caption: '交换两步，比较稿里的日期。',
};
it('serves previous waiting work with new arrivals and counts only end-of-period overflow as rejected', () => {
  expect(diagramSchema.safeParse(capacity).success).toBe(true);
  expect(capacityTrace(capacity, 2)).toEqual([
    { served: 2, waiting: 2, rejected: 2 },
    { served: 2, waiting: 1, rejected: 0 },
    { served: 2, waiting: 2, rejected: 0 },
  ]);
  expect(capacityTrace({ ...capacity, queueLimit: 0 }, 0).map((r) => r.rejected)).toEqual([
    6, 1, 3,
  ]);
  expect(capacityTrace(capacity, 6).at(-1)).toEqual({ served: 3, waiting: 0, rejected: 0 });
  expect(capacityMaximum({ ...capacity, referenceCapacity: 8 })).toBe(8);
  expect(diagramSchema.safeParse({ ...capacity, arrivals: [1, -1] }).success).toBe(false);
  expect(diagramSchema.safeParse({ ...capacity, arrivals: [0, 0] }).success).toBe(false);
});
it('replays each order from the same initial state, copying the value available at that instant', () => {
  expect(diagramSchema.safeParse(order).success).toBe(true);
  expect(eventTrace(order, false)).toEqual([
    ['周一', '待填'],
    ['周五', '待填'],
    ['周五', '周五'],
  ]);
  expect(eventTrace(order, true)).toEqual([
    ['周一', '待填'],
    ['周一', '周一'],
    ['周五', '周一'],
  ]);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [order.events[0], { ...order.events[1], source: 'absent' }],
    }).success,
  ).toBe(false);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [{ ...order.events[0], value: '周一' }, order.events[1]],
    }).success,
  ).toBe(false);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [order.events[0], { ...order.events[1], op: 'execute' }],
    }).success,
  ).toBe(false);
});

const interleaving: InterleavingDiagram = {
  kind: 'interleaving',
  title: '双渠道同时更新同一活动名额',
  actors: ['运营 A', '运营 B'],
  initialState: { 剩余名额: '1', 活动状态: '可报名' },
  schedules: [
    {
      id: 'serial',
      label: '顺序执行',
      summary: 'A 先完成扣减与状态更新，B 读取到最新状态后拒绝重复扣减。',
      steps: [
        { actor: 0, action: '读取剩余名额 = 1', stateChanges: {} },
        {
          actor: 0,
          action: '扣减名额并关闭入口',
          stateChanges: { 剩余名额: '0', 活动状态: '已满' },
        },
        { actor: 1, action: '检查状态发现已满，直接返回', stateChanges: {} },
      ],
    },
    {
      id: 'race',
      label: '交错执行',
      summary: '两位运营同时读到剩余名额为 1，最终导致超发。',
      steps: [
        { actor: 0, action: '读取剩余名额 = 1', stateChanges: {} },
        { actor: 1, action: '同时读取剩余名额 = 1', stateChanges: {} },
        {
          actor: 0,
          action: '写入名额 0',
          stateChanges: { 剩余名额: '0' },
        },
        {
          actor: 1,
          action: '再次扣减写入 -1',
          stateChanges: { 剩余名额: '-1', 活动状态: '超发异常' },
          anomaly: '名额被重复扣减，出现超发。',
        },
      ],
    },
  ],
  caption: '切换不同交错顺序，对比每一步状态变化。',
};

it('validates and deterministically replays interleaving schedules with state diffs and anomalies', () => {
  expect(diagramSchema.safeParse(interleaving).success).toBe(true);

  const serial = evaluateInterleaving(interleaving, 'serial');
  expect(serial.anomalies).toHaveLength(0);
  expect(serial.steps[1]?.changedKeys).toEqual(['剩余名额', '活动状态']);
  expect(serial.finalState).toEqual({ 剩余名额: '0', 活动状态: '已满' });

  const race = evaluateInterleaving(interleaving, 'race');
  expect(race.anomalies).toEqual([{ stepIndex: 3, text: '名额被重复扣减，出现超发。' }]);
  expect(race.finalState).toEqual({ 剩余名额: '-1', 活动状态: '超发异常' });

  expect(diagramSchema.safeParse({ ...interleaving, actors: ['运营 A', '运营 A'] }).success).toBe(
    false,
  );
  expect(diagramSchema.safeParse({ ...interleaving, initialState: {} }).success).toBe(false);
});

const budget: BudgetSimDiagram = {
  kind: 'budget_sim',
  title: '投放预算与获客成本权衡',
  controls: [
    { id: 'spend', label: '日预算', unit: '千元', min: 10, max: 100, step: 10, defaultValue: 40 },
    { id: 'conversion', label: '转化率', unit: '%', min: 1, max: 20, step: 1, defaultValue: 5 },
  ],
  metrics: [
    {
      id: 'leads',
      label: '预计新增客户',
      unit: '人',
      formula: {
        op: 'linear',
        base: 20,
        terms: [
          { controlId: 'spend', weight: 2 },
          { controlId: 'conversion', weight: 10 },
        ],
      },
      threshold: { warnBelow: 100 },
    },
    {
      id: 'saturation',
      label: '渠道饱和度',
      unit: '%',
      formula: {
        op: 'clamp',
        base: 10,
        terms: [{ controlId: 'spend', weight: 1.2 }],
        min: 0,
        max: 100,
      },
      threshold: { warnAbove: 85 },
    },
    {
      id: 'cpa',
      label: '单客成本估算',
      unit: '千元',
      formula: {
        op: 'ratio',
        base: 0,
        terms: [
          { controlId: 'spend', weight: 1 },
          { controlId: 'conversion', weight: 1 },
        ],
        min: 0,
        max: 100,
      },
      threshold: { warnAbove: 10 },
    },
  ],
  takeaway: '只拉高预算而不优化转化率时，饱和度与单客成本会同时触发预警。',
  caption: '调节预算和转化率，观察三项指标变化。',
};

it('evaluates linear, clamp, and ratio budget metrics deterministically with thresholds', () => {
  expect(diagramSchema.safeParse(budget).success).toBe(true);
  const defaults = budgetSimDefaults(budget);
  expect(defaults).toEqual({ spend: 40, conversion: 5 });

  const baseResult = evaluateBudgetSim(budget, defaults);
  expect(baseResult.map((m) => [m.id, m.value, m.status])).toEqual([
    ['leads', 150, 'ok'],
    ['saturation', 58, 'ok'],
    ['cpa', 8, 'ok'],
  ]);

  const stressed = evaluateBudgetSim(budget, { spend: 90, conversion: 2 });
  expect(stressed.map((m) => [m.id, m.value, m.status, m.warnDirection])).toEqual([
    ['leads', 220, 'ok', undefined],
    ['saturation', 100, 'warn', 'above'],
    ['cpa', 45, 'warn', 'above'],
  ]);

  expect(
    diagramSchema.safeParse({
      ...budget,
      metrics: [
        {
          ...budget.metrics[0]!,
          formula: { op: 'linear', base: 0, terms: [{ controlId: 'missing', weight: 1 }] },
        },
      ],
    }).success,
  ).toBe(false);
});

const probe: PipelineProbeDiagram = {
  kind: 'pipeline_probe',
  title: '转化漏斗流失定位',
  stages: [
    { id: 'landing', label: '落地页曝光', role: '展示核心卖点并引导点击' },
    { id: 'form', label: '表单填写', role: '收集必要字段并校验格式' },
    { id: 'checkout', label: '提交确认', role: '完成提交并展示结果反馈' },
  ],
  scenarios: [
    {
      id: 'mobile_drop',
      label: '移动端提交率骤降',
      symptom: '落地页点击正常，但最终提交数下降 60%。',
      culpritStageId: 'form',
      diagnosis: '表单新增了非必填却强制校验的字段，导致移动端用户在表单阶段大量跳出。',
      hops: [
        { stageId: 'landing', status: 'ok', input: '1000 次访问', output: '420 次进入表单' },
        {
          stageId: 'form',
          status: 'dropped',
          input: '420 次进入表单',
          output: '仅 90 次通过校验',
        },
        { stageId: 'checkout', status: 'ok', input: '90 次提交', output: '88 次成功确认' },
      ],
    },
  ],
  caption: '点击各环节排查转化流失位置。',
};

it('validates pipeline_probe scenarios and evaluates learner culprit guesses', () => {
  expect(diagramSchema.safeParse(probe).success).toBe(true);
  expect(evaluatePipelineProbeGuess(probe.scenarios[0]!, 'form').correct).toBe(true);
  expect(evaluatePipelineProbeGuess(probe.scenarios[0]!, 'checkout').correct).toBe(false);

  expect(
    diagramSchema.safeParse({
      ...probe,
      scenarios: [{ ...probe.scenarios[0]!, culpritStageId: 'unknown' }],
    }).success,
  ).toBe(false);
});

it('flags incoherent simulator definitions via checkV2DiagramCoherence', () => {
  expect(checkV2DiagramCoherence(budget)).toEqual([]);
  expect(checkV2DiagramCoherence(probe)).toEqual([]);

  const deadSlider: BudgetSimDiagram = {
    ...budget,
    metrics: [
      {
        id: 'flat',
        label: '常量',
        formula: {
          op: 'clamp',
          base: 50,
          terms: [{ controlId: 'spend', weight: 0 }],
          min: 0,
          max: 100,
        },
        threshold: { warnAbove: 10 },
      },
    ],
  };
  expect(checkV2DiagramCoherence(deadSlider).length).toBeGreaterThanOrEqual(2);

  const okCulprit: PipelineProbeDiagram = {
    ...probe,
    scenarios: [
      {
        ...probe.scenarios[0]!,
        hops: probe.scenarios[0]!.hops.map((h) => ({ ...h, status: 'ok' })),
      },
    ],
  };
  expect(checkV2DiagramCoherence(okCulprit)).toHaveLength(1);
});
