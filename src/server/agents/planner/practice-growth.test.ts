import { expect, it } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { growthTargets } from '../../domain/practice-growth';
import { growPractice } from './practice-growth';

it('requires one independent approval for the requested duty and skips reusable questions', async () => {
  const old = {
    area: 0,
    core: true,
    duty: '跟进交付',
    skillId: 'open.demo',
    title: '交付',
    exercise: '今天应到货的清单在哪里？',
    criteria: ['确认渠道', '核对范围'],
  };
  const targets = growthTargets('采购员', [old], new Set(), 6, 0);
  const items = [
    '签收和出库时间冲突，应向哪方核实？',
    '你会如何选择交付地点？',
    '若收件人不在，如何联系？',
    '如果单据记录错了，怎么操作？',
    '缺少运单，如何判断是否发货？',
    '今天应到货的清单在哪里？',
  ].map((exercise, slot) => ({
    slot,
    topic: {
      title: '交付',
      exercise,
      duty: slot === 1 ? '编造的职责' : old.duty,
      knowledge: '按单据核查',
      criteria: ['说明选择', '说明方法'],
    },
  }));
  const checks = [0, 2, 2, 3].map((slot) => ({
    slot,
    judgment: slot === 3 ? 'reusable' : 'new',
    difference: '对比不同签收时间',
  }));
  const model = new FakeLLM({
    'planner.grow_practice': [{ content: JSON.stringify({ items }) }],
    'planner.check_practice': [{ content: JSON.stringify({ checks }) }],
  });
  const result = await growPractice(
    '采购员',
    targets,
    [old],
    { evalRunId: 'mock', recordCall: () => undefined },
    new AbortController().signal,
    createModelAdapter(model, 'local').generateStructured,
  );
  expect(result?.approved.map((a) => a.topic.exercise)).toEqual([items[0]!.topic.exercise]);
});

it('keeps distinct practice formats across the offline shortlist for a shared duty', async () => {
  const duty = '规划首页上线';
  const seed = {
    area: 0,
    core: true,
    duty,
    skillId: 'open.demo',
    title: '首页上线',
    exercise: '首页发布时间变了，你先核对哪一项安排？',
    criteria: ['说明排期限制', '核对新计划'],
  };
  const role = '平台运营';
  const targets = growthTargets(role, [seed], new Set(), 3, 1, 0);
  expect(new Set(targets.map((target) => target.angle.dimension)).size).toBe(3);
  const result = await growPractice(
    role,
    targets,
    [seed],
    { evalRunId: 'mock', recordCall: () => undefined },
    new AbortController().signal,
    createModelAdapter(new FakeLLM(), 'local').generateStructured,
  );
  const approved = result?.approved ?? [];
  expect(approved).toHaveLength(3);
  expect(approved.map(({ topic }) => topic.format)).toEqual([
    'foundation',
    'experience',
    'foundation',
  ]);
  expect(approved.find(({ topic }) => topic.format === 'experience')?.topic.exercise).toContain(
    '由你独立完成',
  );
});
