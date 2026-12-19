import { expect, it } from 'vitest';
import { alignAnswers, type comparisonSide } from './answer-comparison';

const before: ReturnType<typeof comparisonSide> = {
  reportId: 'before',
  qaId: 'first',
  question: '如何核对结果？',
  answer: '查流水',
  answerIds: ['a1'],
  findings: [],
  criteria: [{ criterionId: 'a', description: '说明查询依据' }],
  rubric: '1',
  questionsVersion: '1',
  completedAt: null,
};
it('aligns immutable criteria by ID and flags changed wording even within the same rubric version', () => {
  const after = {
    ...before,
    criteria: [
      { criterionId: 'b', description: '说明查询依据' },
      { criterionId: 'a', description: '给出具体标识' },
    ],
  };
  const view = alignAnswers(before, after);
  expect(view).toMatchObject({
    questionChanged: false,
    rubricChanged: true,
    rows: [
      { id: 'a', before: { description: '说明查询依据' }, after: { description: '给出具体标识' } },
      { id: 'b', before: { description: undefined, findings: [] } },
    ],
  });
});
it('distinguishes question wording, question version and rubric version changes', () => {
  expect(alignAnswers(before, { ...before, question: '换一题' }).questionChanged).toBe(true);
  expect(alignAnswers(before, { ...before, questionsVersion: '2' }).questionChanged).toBe(true);
  expect(alignAnswers(before, { ...before, rubric: '2' })).toMatchObject({
    questionChanged: false,
    rubricChanged: true,
  });
});
