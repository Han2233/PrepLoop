import { expect, it } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { selectLessonSources } from './select-sources';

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
