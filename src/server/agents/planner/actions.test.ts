import { describe, expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { actionPlanSchema, rankReviewActions, type ActionPlanInput } from './actions';

const input: ActionPlanInput = {
  route: [
    { area: '事务边界', skills: ['多步写入'] },
    { area: '缓存一致性', skills: ['删除失败的补偿'] },
  ],
  actions: [
    {
      key: 'A1',
      type: 're_answer',
      skill: '删除失败的补偿',
      area: 2,
      feedback: [
        {
          question: '主问题 1',
          issue: '表达不清',
          claim: '回答先说按分页大小，又改为固定每批 100 条。',
          advice: '整理后重新回答。',
        },
      ],
    },
    {
      key: 'A2',
      type: 'learn',
      skill: '删除失败的补偿',
      area: 2,
      feedback: [
        {
          question: '主问题 1',
          issue: '知识缺口',
          claim: '回答把第二次删除失败交给过期时间。',
          advice: '学习删除失败后的补偿方式。',
        },
      ],
    },
    { key: 'A3', type: 'supply_facts', skill: '本人负责的部分', area: null, feedback: [] },
    { key: 'A4', type: 'learn', skill: '多步写入', area: 1, feedback: [] },
  ],
};
const keys = input.actions.map((a) => a.key);

describe('action plan schema', () => {
  const schema = actionPlanSchema(keys);
  const order = keys.map((key) => ({ key, reason: '这项在准备路线靠前的方向。' }));
  it('accepts every action ranked once', () => {
    expect(schema.safeParse({ order }).success).toBe(true);
  });
  it.each([
    [order.slice(1)],
    [[...order, order[0]]],
    [[...order.slice(1), { key: 'A9', reason: '不存在的行动。' }]],
    [[{ ...order[0], reason: '短' }, ...order.slice(1)]],
    [[{ ...order[0], reason: '很长'.repeat(61) }, ...order.slice(1)]],
    [[{ ...order[0], status: 'done' }, ...order.slice(1)]],
  ])('rejects missing, repeated, unknown or malformed ranks (%#)', (ranked) => {
    expect(schema.safeParse({ order: ranked }).success).toBe(false);
  });
  it.each(['排在 A1 之后，先理清删除失败的补偿。', '它是a2的前提。', '先学（A4）再回答。'])(
    'rejects a reason that names another action by its internal key: %s',
    (reason) => {
      const result = schema.safeParse({ order: [{ ...order[0]!, reason }, ...order.slice(1)] });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['order', 0, 'reason']);
    },
  );
  it('keeps reasons whose letters and digits only resemble a key', () => {
    const reason = '排在删除失败的补偿之后，A10 号接口和 MA1 方案都按路线顺序。';
    expect(schema.safeParse({ order: [{ ...order[0]!, reason }, ...order.slice(1)] }).success).toBe(
      true,
    );
  });
});

describe('rankReviewActions', () => {
  it('ranks offline by route, studying before re-answering, with honest reasons', async () => {
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    const { output, promptRef } = await rankReviewActions(
      input,
      { evalRunId: 'scratch', recordCall: vi.fn() },
      undefined,
      adapter.generateStructured,
    );
    expect(output.order.map((o) => o.key)).toEqual(['A4', 'A2', 'A1', 'A3']);
    expect(output.order[0]!.reason).toBe(
      '这项属于准备路线第 1 个方向「事务边界」，按路线顺序排在这里。',
    );
    expect(output.order[3]!.reason).toBe('这项不在本次准备路线里，排在路线技能之后。');
    expect(promptRef).toMatch(/^planner\.rank_actions@2#/);
  });
  it('asks again when a reason shows an internal key, and keeps the reworded order', async () => {
    const leaked = keys.map((key, i) => ({
      key,
      reason: i ? '排在 A' + i + ' 之后，按路线顺序。' : '这项在准备路线第 1 个方向。',
    }));
    const named = keys.map((key, i) => ({
      key,
      reason: i ? '排在上一项技能之后，按路线顺序。' : '这项在准备路线第 1 个方向。',
    }));
    const transport = new FakeLLM({
      'planner.rank_actions': [
        { content: JSON.stringify({ order: leaked }) },
        { content: JSON.stringify({ order: named }) },
      ],
    });
    const complete = vi.spyOn(transport, 'complete');
    const { output } = await rankReviewActions(
      input,
      { evalRunId: 'scratch', recordCall: vi.fn() },
      undefined,
      createModelAdapter(transport, 'fake').generateStructured,
    );
    expect(complete).toHaveBeenCalledTimes(2);
    expect(output.order.map((o) => o.reason)).toEqual(named.map((o) => o.reason));
    expect(complete.mock.calls[0]![0].system).toContain('不要写 key');
  });
  it('uses a scripted model order and refuses one that skips an action', async () => {
    const reply = (order: { key: string; reason: string }[]) => ({
      content: JSON.stringify({ order }),
    });
    const full = keys.map((key) => ({ key, reason: '模型按路线写的理由。' }));
    const transport = new FakeLLM({
      'planner.rank_actions': [
        reply([...full].reverse()),
        reply(full.slice(1)),
        reply(full.slice(1)),
      ],
    });
    const complete = vi.spyOn(transport, 'complete');
    const adapter = createModelAdapter(transport, 'fake');
    const ctx = { evalRunId: 'scratch', recordCall: vi.fn() };
    const first = await rankReviewActions(input, ctx, undefined, adapter.generateStructured);
    expect(first.output.order.map((o) => o.key)).toEqual(['A4', 'A3', 'A2', 'A1']);
    // The route and feedback travel as data; the system prompt stays the same for every review.
    expect(complete.mock.calls[0]![0].system).not.toContain('删除失败的补偿');
    await expect(
      rankReviewActions(input, ctx, undefined, adapter.generateStructured),
    ).rejects.toMatchObject({ code: 'invalid_schema' });
  });
});
