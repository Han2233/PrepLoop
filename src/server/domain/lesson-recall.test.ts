import { expect, it } from 'vitest';
import { practiceDigest, practiceIntent, recallTask } from './lesson-recall';

const task = {
  exercise: '两种投放方案的总预算相同，应当比较哪些证据？',
  criteria: ['说明评价口径。'],
};
const course = {
  ownerId: 'a',
  projectId: 'p',
  id: 'l',
  idempotencyKey: 'k',
  roleConfigVersion: 'v',
  skillId: 's',
  source: { kind: 'skill', skillId: 's' } as const,
  content: {
    title: '研究方法',
    skillId: 's',
    target: task,
    objectives: ['比较依据'],
    steps: ['A', 'B'].map((id) => ({
      id,
      title: id,
      body: id,
      narration: id,
      sourcePassageIds: [],
    })),
    practice: [],
    sourcePassageIds: [],
  },
};
it('resolves explicit lesson intent before account settings and leaves the default unspecified', () => {
  expect(practiceIntent(false, true)).toEqual({ enabled: false, source: 'lesson' });
  expect(practiceIntent(true, false)).toEqual({ enabled: true, source: 'lesson' });
  expect(practiceIntent(null, true)).toEqual({ enabled: true, source: 'account' });
  expect(practiceIntent(null, false)).toEqual({ enabled: false, source: 'account' });
  expect(practiceIntent(null, null)).toEqual({ enabled: false, source: 'unspecified' });
});
it('binds the target to the published lesson and owner, including the evaluation criteria', () => {
  expect(recallTask(course)).toEqual({ prompt: task.exercise, criteria: task.criteria });
  const changed = {
    ...course,
    content: { ...course.content, target: { ...task, criteria: ['给出具体例子。'] } },
  };
  for (const other of [
    changed,
    { ...course, ownerId: 'b' },
    { ...course, roleConfigVersion: 'v2' },
  ])
    expect(practiceDigest(course)).not.toBe(practiceDigest(other));
  expect(recallTask(course, true).reason).toBe('inactive');
  expect(recallTask({ ...course, skillId: 'other' }).reason).toBe('inactive');
  expect(recallTask({ ...course, content: { ...course.content, target: undefined } }).reason).toBe(
    'missing',
  );
});
it.each([
  '结合上图选出合适的方案。',
  '如果你刚说的想法没有得到支持，下一步是什么？',
  '沿用你的方案，成本会怎么变？',
  'What if the example you mentioned changes?',
  '为什么？',
  '比较两点。参考答案是看结果。',
  '如何联系 alice@example.com？',
])('declines incomplete or revealing prompts %s', (exercise) => {
  expect(
    recallTask({ ...course, content: { ...course.content, target: { ...task, exercise } } }).prompt,
  ).toBeUndefined();
});
it('keeps the same binding for JSONB and parsed projections but respects array order', () => {
  const target = { criteria: task.criteria, exercise: task.exercise };
  const reordered = { ...course, content: { ...course.content, target } };
  expect(practiceDigest(course)).toBe(practiceDigest(reordered));
  expect(practiceDigest(course)).not.toBe(
    practiceDigest({
      ...course,
      content: { ...course.content, steps: [...course.content.steps].reverse() },
    }),
  );
});
