import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { confirmInternetTarget } from './internet-role';

const jd = '负责直播间推荐流量的分配与策略评估。';
const resume = '做过直播间运营，负责渠道投放。';
it.each([
  ['internet', '推荐流量的分配', true],
  ['internet', '负责渠道投放', false],
  ['internet', '', false],
  ['outside', '直播间推荐流量', false],
  ['unclear', '直播间推荐流量', false],
])('requires current source evidence for %s with quote "%s"', async (scope, evidence, expected) => {
  const model = new FakeLLM({
    'planner.role_scope': [{ content: JSON.stringify({ scope, evidence }) }],
  });
  const spy = vi.spyOn(model, 'complete');
  const scoped = await confirmInternetTarget(
    { jd, goal: '', resume },
    { evalRunId: 'unit', recordCall: vi.fn() },
    new AbortController().signal,
    createModelAdapter(model, 'offline').generateStructured,
  );
  expect(scoped).toBe(expected);
  expect(JSON.stringify(spy.mock.calls[0]![0].messages)).not.toContain(resume);
});
