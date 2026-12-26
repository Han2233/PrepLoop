import { expect, it, vi } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { generateExtraPractice } from './extra-practice';
import { type Lesson } from '../../../lib/lesson';

const lesson: Lesson = {
  title: '表达证据的范围',
  skillId: 'topic',
  objectives: ['区分直接证据与假设'],
  sourcePassageIds: [],
  practice: [],
  target: { exercise: '什么时候能将小组意见推广到全体？', criteria: ['说明代表性。'] },
  steps: ['说明范围', '检查遗漏'].map((title, i) => ({
    id: 'step-' + (i + 1),
    title,
    body: title,
    narration: title,
    sourcePassageIds: [],
  })),
};
const item = {
  kind: 'single_choice',
  prompt: '邀请名单只包含付费成员，能推断免费成员也赞成吗？',
  answer: '没有免费成员的证据',
  options: ['没有免费成员的证据', '全部赞成'],
  explanation: '其他人没有被邀请。',
};
function trial(option = 1, conflict = false, question = item.prompt) {
  const content = (o: object) => ({ content: JSON.stringify(o) });
  const fake = new FakeLLM({
    'lesson.extra_practice': [content({ item: { ...item, prompt: question } })],
    'lesson.solve_choice': [
      content({
        established: '只邀请部分成员',
        ruledOut: '全员参与',
        unresolved: '其他人的意见',
        evidenceQuote: '付费成员',
      }),
    ],
    'lesson.transfer': [
      content({
        verdict: 'keep',
        taughtDecision: '如何推广结论',
        testedDecision: '是否存在代表性',
        selectedOption: option,
        evidenceQuote: '只包含付费成员',
        reason: '新条件明确排除一组。',
      }),
    ],
    'lesson.check_choice': [
      content({
        verdict: conflict ? 'conflict' : 'consistent',
        reason: '检查解释是否有依据。',
        optionQuote: conflict ? '没有被邀请' : '',
      }),
    ],
  });
  const send = vi.spyOn(fake, 'complete');
  return {
    send,
    run: (input = lesson) =>
      generateExtraPractice(
        input,
        { evalRunId: 'example', recordCall: vi.fn() },
        undefined,
        createModelAdapter(fake, 'fake').generateStructured,
      ),
  };
}
it('keeps a separate variation only after an independent solution, transfer and explanation check', async () => {
  const { send, run } = trial();
  const result = await run();
  expect(result.item).toEqual(item);
  expect(result.calls).toHaveLength(4);
  const inputs = send.mock.calls.map(([request]) => JSON.parse(request.messages[0]!.content));
  expect(inputs[1]).toEqual({ question: item.prompt });
  expect(inputs[2]).not.toHaveProperty('answer');
  expect(inputs[2]).not.toHaveProperty('explanation');
  expect(inputs[3].explanation).toBe(item.explanation);
  expect(lesson.practice).toEqual([]);
});
it('blocks copied tasks, different blind answers, faulty explanations and unbound sources', async () => {
  expect(await trial(1, false, lesson.target!.exercise).run()).toEqual({ reason: 'not_distinct' });
  expect(await trial(2).run()).toEqual({ reason: 'answer_conflict' });
  expect(await trial(1, true).run()).toEqual({ reason: 'explanation' });
  const stale = trial();
  expect(
    await stale.run({
      ...lesson,
      teachingBasis: {
        reference: {
          id: 'unknown.card',
          version: 1,
          title: '旧版',
          url: 'https://example.org',
          sourceVersion: 'v1',
        },
      },
    }),
  ).toEqual({ reason: 'unavailable' });
  expect(stale.send).not.toHaveBeenCalled();
});
