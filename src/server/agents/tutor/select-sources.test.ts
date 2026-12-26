import { expect, it } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { sourceCandidates, selectLessonSources } from './select-sources';

const ctx = { evalRunId: 'unit', recordCall: () => {} };
const target = { exercise: '辨认一个独立条件', criteria: ['指出条件'], judgment: '选出所需条件' };
const candidates = [{ title: '参考段落', text: '这是候选文字' }];
it('can omit every candidate and rejects duplicate or invented references', async () => {
  for (const passages of [[1, 1], [2], [0]]) {
    const reply = { content: JSON.stringify({ passages }) };
    const fake = new FakeLLM({ 'lesson.select_sources': [reply, reply] });
    expect(
      await selectLessonSources(
        target,
        candidates,
        ctx,
        undefined,
        createModelAdapter(fake, 'fake').generateStructured,
      ),
    ).toEqual({ passages: [], call: null });
  }
  const fake = new FakeLLM({ 'lesson.select_sources': [{ content: '{"passages":[]}' }] });
  expect(
    await selectLessonSources(
      target,
      candidates,
      ctx,
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    ),
  ).toMatchObject({ passages: [], call: { responseModel: 'fake' } });
});

it('uses only a matching reserve passage to fill a missing condition and keeps the frozen source numbers', async () => {
  const boundaries = [
    {
      criterion: 1,
      basis: '确认曝光主体',
      condition: '主体固定',
      counterexample: '随机分组有交叉',
      remedy: '应先核实分流单位',
    },
  ];
  const list = [
    { title: '投放', text: '确认曝光主体。' },
    { title: '其他知识', text: '核对入场资格。', pinned: true as const },
    { title: '实验', text: '固定分流单位，避免随机分组的对象出现交叉。', pinned: true as const },
    { title: '一样的内容', text: '确认曝光主体。', pinned: true as const },
  ];
  expect(sourceCandidates(list, boundaries).map((x) => x.number)).toEqual([1, 3]);
  expect(sourceCandidates(list, undefined).map((x) => x.number)).toEqual([1]);
  for (const [choice, expected] of [
    [2, []],
    [3, [3]],
  ] as const) {
    const proposal = { content: JSON.stringify({ passages: [choice] }) };
    const fake = new FakeLLM({ 'lesson.select_sources': [proposal, proposal] });
    const result = await selectLessonSources(
      { ...target, boundaries },
      list,
      ctx,
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    expect(result.passages).toEqual(expected);
  }
});

it('does not add an unrelated excerpt on a single shared bigram', () => {
  const rows = [{ title: '不相关', text: '遇到例外不能扩大范围。', pinned: true as const }];
  const plan = [
    { criterion: 1, basis: '不能', condition: '甲', counterexample: '乙', remedy: '丙' },
  ];
  expect(sourceCandidates(rows, plan)).toEqual([]);
});

it('does not discard a credential rejection as an empty reference list', async () => {
  const { ModelCallError } = await import('../../ai/types');
  const rejected = new ModelCallError('provider_error', 402);
  await expect(
    selectLessonSources(target, candidates, ctx, undefined, async () => {
      throw rejected;
    }),
  ).rejects.toBe(rejected);
});
