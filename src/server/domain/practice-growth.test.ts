import { expect, test } from 'vitest';
import { growthTargets, missingQuestions, freshQuestion } from './practice-growth';

const seeds = ['灯光调试', '听众入场', '场地安排'].map((duty, area) => ({
  area,
  duty,
  title: duty,
  skillId: 'practice.' + area,
  core: true,
  criteria: ['对照当前清单', '确认授权范围'],
  exercise: '假设要处理' + duty + '，手上有 2 个名额，先找谁核实？',
}));
test('uses unused role decisions, rotates angles and respects a selected area', () => {
  const answers = new Set([seeds[0]!.skillId]);
  expect(missingQuestions(seeds, answers, 3)).toBe(1);
  expect(missingQuestions(seeds, answers, 3, 0)).toBe(3);
  expect(missingQuestions(seeds, answers, 1)).toBe(0);
  const first = growthTargets('演出统筹', seeds, answers, 6, 0);
  expect(first).toHaveLength(6);
  expect(new Set(first.slice(0, 3).map((t) => t.duty)).size).toBe(3);
  expect(first.every((t) => t.angle.family === 'general')).toBe(true);
  const selected = growthTargets('演出统筹', seeds, answers, 2, 1, 1);
  expect(selected.every((t) => t.area === 1)).toBe(true);
  expect(selected[0]?.angle.id).not.toBe(
    growthTargets('演出统筹', seeds, answers, 2, 0, 1)[0]?.angle.id,
  );
});
test('rejects renamed, renumbered or context-dependent questions', () => {
  expect(freshQuestion(seeds, '假设要处理灯光调试，手上有 42 个名额，先找谁核实？')).toBe(false);
  expect(freshQuestion(seeds, '还是那件事，下一步你会找谁？')).toBe(false);
  expect(freshQuestion(seeds, '你先找谁沟通，并怎样核实最新的安排？')).toBe(false);
  expect(freshQuestion(seeds, '入场推迟，你会指定谁负责并留下哪项记录？')).toBe(false);
  expect(freshQuestion(seeds, '先采取什么行动？为什么？')).toBe(false);
  expect(freshQuestion(seeds, '假设主办方临时缩减观众席，你会以哪条记录为准？')).toBe(true);
});
