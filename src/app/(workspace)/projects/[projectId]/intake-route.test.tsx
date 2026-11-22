import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { GeneratedRoute } from './intake-route';

vi.mock('../intake-actions', () => ({ retryPreparationIntake: vi.fn() }));
vi.mock('@/components/lessons/start-lesson', () => ({ StartLesson: () => null }));

const topic = {
  title: '选择行动',
  catalogSkill: null,
  exercise: '你会先向哪位受访者核实？',
  criteria: ['旧路线给出的具体判据', '给出证据'],
};

it.each([undefined, { model: 'fake', promptRef: 'planner.intake.match@1#fake' }])(
  'keeps the original exercise visible and answer-bearing criteria behind a separate disclosure',
  (matching) => {
    const html = renderToStaticMarkup(
      <GeneratedRoute
        projectId="project"
        snapshot={{
          plan: {
            title: '访谈',
            roleName: '用户研究员',
            summary: '先尝试再核对。',
            bank: null,
            resumeExcerpt: null,
            jdExcerpt: null,
            areas: [
              { title: '开始', topics: [topic] },
              { title: '进阶', topics: [{ ...topic, title: '另一项行动' }] },
            ],
          },
          bank: null,
          model: 'fake',
          promptRef: 'planner.intake@1#fake',
          matching,
        }}
      />,
    );
    const firstExercise = html.indexOf(topic.exercise);
    const firstCriterion = html.indexOf(topic.criteria[0]!);
    const toggleStart = html.lastIndexOf('<details', firstCriterion);
    const disclosure = html.slice(toggleStart, firstCriterion);
    expect(firstExercise).toBeGreaterThan(-1);
    expect(firstExercise).toBeLessThan(toggleStart);
    expect(disclosure).toContain('查看评价要点（可能含参考答案）');
    expect(disclosure.slice(0, disclosure.indexOf('>'))).not.toContain('open');
  },
);
