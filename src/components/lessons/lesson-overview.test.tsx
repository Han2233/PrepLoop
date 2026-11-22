import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Lesson } from '@/lib/lesson';
import { LessonOverview } from './lesson-overview';

it('puts the saved route, actual teaching and optional question together without revealing the solution', () => {
  const q = {
    kind: 'short_answer' as const,
    prompt: '你会先核实什么？',
    answer: '隐藏答案',
    explanation: '隐藏解析',
  };
  const lesson: Lesson = {
    title: '一堂课',
    skillId: 'demo',
    independentJudgment: '哪条信息会改变决定？',
    target: { exercise: '路线原文', criteria: ['依据明确'] },
    objectives: ['解释原因'],
    steps: [
      {
        id: 'step-1',
        title: '课堂实例',
        body: '正文',
        narration: '讲解的原话',
        sourcePassageIds: [],
        check: q,
      },
    ],
    practice: [],
    sourcePassageIds: [],
  };
  const render = (sample: Lesson) =>
    renderToStaticMarkup(<LessonOverview lesson={sample} projectId="project" lessonId="course" />);
  const html = render(lesson);
  for (const value of [
    lesson.independentJudgment!,
    lesson.target!.exercise,
    lesson.steps[0]!.narration,
    q.prompt,
  ])
    expect(html).toContain(value);
  expect(render({ ...lesson, previousLesson: { id: 'prior', title: '上一课' } })).toContain(
    '/projects/project/lessons/prior/overview',
  );
  expect(html).not.toMatch(/隐藏答案|隐藏解析/);
  expect(
    render({ ...lesson, independentJudgment: undefined, target: undefined, steps: [] }),
  ).toContain('这节课没有留题');
});
