import { expect, it } from 'vitest';
import { nextSection, uniqueExercises } from './section-exercises';

const baseline = {
  title: '判断申请是否超额',
  duty: '审核申请',
  exercise: '申请额度为50元，现申请55元。是否超额？请说明依据。',
  criteria: ['将申请额与上限比较', '正确说明是否超过上限'],
};

it('sets aside the same question with changed punctuation, quantities or wording', () => {
  const similar = {
    ...baseline,
    title: '核对申请的额度限制',
    exercise: '限额为80元，申请金额为90元，需要退回吗？请说明判断依据。',
  };
  expect(
    uniqueExercises(
      [baseline],
      [
        { ...baseline, title: '申请检查', exercise: baseline.exercise.replace(/[。？]/gu, '!') },
        { ...baseline, title: '超过额度了吗', exercise: baseline.exercise.replace(/5/gu, '6') },
        similar,
      ],
    ),
  ).toEqual([]);
  expect(uniqueExercises([], [baseline, similar])).toEqual([baseline]);
});

it('keeps distinct judgments within a duty despite substantial shared case text', () => {
  const exercise = {
    ...baseline,
    title: '确认签字有效期',
    exercise: '申请额度为50元，现申请55元。签字到期后能否提交？请说明依据。',
    criteria: ['查签字生效日与失效日', '说明申请应以哪个日期为准'],
  };
  expect(uniqueExercises([baseline], [exercise])).toEqual([exercise]);
  const distinct = {
    ...baseline,
    title: '计算剩余额度',
    exercise: '申请额度为50元，已用37元。这次还可以申请多少钱？',
    criteria: ['用上限减去已用额', '核对金额和单位'],
  };
  expect(uniqueExercises([baseline], [distinct])).toEqual([distinct]);
});

it('continues running work and prioritizes requested then empty core sections', () => {
  const item = { status: 'pending', priority: 'core', requested: false } as const;
  const items = [item, { ...item, priority: 'extra', requested: true }, item] as const;
  expect(nextSection(items, [2, 0, 0])).toBe(1);
  expect(
    nextSection(
      [item, { ...items[1], status: 'running' }, { ...item, requested: true }],
      [0, 0, 0],
    ),
  ).toBe(1);
  expect(nextSection([item, { ...item, priority: 'extra' }, item], [1, 0, 0])).toBe(2);
  expect(nextSection([item, { ...item, priority: 'extra' }], [1, 0])).toBe(0);
  expect(
    nextSection(
      [
        { ...item, status: 'failed', requested: true },
        { ...item, status: 'ready' },
      ],
      [0, 3],
    ),
  ).toBe(-1);
});
