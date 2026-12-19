import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { GeneratedRoute, Planning, TopicDetails } from './intake-route';

vi.mock('../intake-actions', () => ({ retryPreparationIntake: vi.fn() }));

const topic = {
  title: '选择行动',
  catalogSkill: null,
  exercise: '你会先向哪位受访者核实？',
  criteria: ['旧路线给出的具体判据', '给出证据'],
};

it.each([undefined, { model: 'fake', promptRef: 'planner.intake.match@1#fake' }])(
  'offers one link per topic, marking only the selected topic, with verified counts in the sidebar',
  (matching) => {
    const snapshot = snapshotSchema.parse({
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
    });
    const html = renderToStaticMarkup(
      <GeneratedRoute
        projectId="project"
        snapshot={snapshot}
        areas={projectCurriculum(snapshot.plan, snapshot.bank, 'project').areas}
        recommendedSkill="open.practice2.topic1"
        states={{ 'open.practice1.topic1': { status: 'reassessed' } }}
      />,
    );
    expect(html).toContain('href="/projects/project?skill=open.practice1.topic1"');
    expect(html).toContain('href="/projects/project?skill=open.practice2.topic1"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain(
      '路线共 2 项技能，待验证 1，发现缺口 0，补强待复测 0，已展现 0，已复测 1',
    );
    expect(html).not.toContain(topic.exercise);
    expect(html).not.toContain(topic.criteria[0]);
  },
);

it('keeps the assessment criteria behind a closed disclosure for the selected skill only', () => {
  const html = renderToStaticMarkup(
    <TopicDetails projectId="project" topic={{ ...topic, skillId: 'open.practice1.topic1' }} />,
  );
  expect(html).toContain('查看评价要点');
  expect(html).toContain(topic.criteria[0]);
  expect(html).not.toMatch(/<details[^>]* open/);
  expect(html).toContain('/projects/project/skills?skill=open.practice1.topic1#skill-record');
});

it('keeps simulation, review and history accessible when the updated route needs a retry', () => {
  const html = renderToStaticMarkup(
    <Planning
      id="project"
      goal=""
      job={{ id: 'job', status: 'failed', lastError: null }}
      updating
    />,
  );
  expect(html).toContain('重试更新');
  expect(html).toContain('href="/projects/project/interviews"');
  expect(html).toContain('href="/projects/project/reviews"');
  expect(html).toContain('href="/projects/project/history"');
  expect(html).not.toContain('开始面试');
});
