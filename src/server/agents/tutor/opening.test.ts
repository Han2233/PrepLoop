import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import type { LessonMaterials } from './index';
import { auditOpening, openingReady } from './opening';

const opening = {
  title: '先确认故障范围',
  body: '先比较改版前后报错的请求数量，确保用的是同一个统计窗口。',
  narration: '先看受影响的是所有用户，还是部分用户。',
  sourceNumbers: [],
};
const materials: LessonMaterials = {
  role: '互联网产品运营',
  skill: '异常定位',
  criteria: ['按同一统计窗口确定受影响范围'],
  requirements: [],
  passages: [],
  feedback: null,
};
const valid = { ok: true, quote: 'line-1', reason: '比较使用同一口径。' };

it('rejects an untraceable quote and names only its field on the retry', async () => {
  const error = { ...valid, quote: '从未出现的假设' };
  const fake = new FakeLLM({
    'lesson.audit_opening': [
      { content: JSON.stringify({ accuracy: error, scope: valid, delivery: valid }) },
      { content: JSON.stringify({ accuracy: valid, scope: valid, delivery: valid }) },
    ],
  });
  const spy = vi.spyOn(fake, 'complete');
  const recordCall = vi.fn();
  const result = await auditOpening(
    materials,
    opening,
    { evalRunId: 'unit', recordCall },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(openingReady(result.output)).toBe(true);
  expect(spy.mock.calls[1]?.[0].messages.at(-1)?.content).toContain('$.accuracy.quote');
  expect(spy.mock.calls[1]?.[0].messages.at(-1)?.content).not.toContain(error.quote);
  expect(recordCall.mock.calls.map(([row]) => row.status)).toEqual(['failed', 'succeeded']);
});

it('requires approval in all three checks and keeps the failure reason', async () => {
  const denied = {
    ...valid,
    ok: false,
    quote: 'line-2',
    reason: '讲稿没有说明用哪个维度划分用户。',
  };
  const fake = new FakeLLM({
    'lesson.audit_opening': [
      { content: JSON.stringify({ accuracy: valid, scope: valid, delivery: denied }) },
    ],
  });
  const result = await auditOpening(
    materials,
    opening,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(openingReady(result.output)).toBe(false);
  expect(result.output.delivery).toEqual(denied);
});
