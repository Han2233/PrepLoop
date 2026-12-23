import { CoreDutyRing } from '@/components/skills/route-progress';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { projectCurriculum, snapshotSchema } from '@/server/services/project-role';
import { GeneratedRoute, Planning, TopicDetails } from './intake-route';
import { publicCards } from '@/server/domain/public-bank';

vi.mock('./practice-growth-action', () => ({ addPracticeQuestions: vi.fn() }));
vi.mock('./section-actions', () => ({
  prioritizePreparationSection: vi.fn(),
  reportCard: vi.fn(),
}));
vi.mock('../intake-actions', () => ({ retryPreparationIntake: vi.fn() }));
vi.mock('@/components/common/refresh-while-pending', () => ({ RefreshWhilePending: () => null }));
vi.mock('@/app/(workspace)/queue-note', () => ({ QueueNote: () => null }));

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
  expect(html).not.toContain('答案存疑');
  expect(html).toContain(topic.criteria[0]);
  expect(html).not.toMatch(/<details[^>]* open/);
  expect(html).toContain('/projects/project/skills?skill=open.practice1.topic1#skill-record');
});

it('offers a private self-check with the public question and source while the route is queued', () => {
  const card = publicCards.find((value) => value.id === 'data.experiment-assignment')!;
  const markup = renderToStaticMarkup(
    <Planning
      id="project"
      goal="准备数据分析师"
      job={{ id: 'test', status: 'queued', lastError: null }}
      warmup={card}
    />,
  );
  expect(markup).toContain(card.foundation);
  expect(markup).toContain('写下你的答案');
  expect(markup).toContain('核对参考要点');
  expect(markup).toContain(card.sourceUrl);
  expect(markup).toMatch(/id="warmup-answer" hidden/);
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

it('opens published practice while keeping queued blocks and failed actions in the directory', () => {
  const areas = [
    { title: '访谈准备', topics: [{ ...topic, knowledge: '先复核访谈对象的原话。' }] },
    { title: '整理观察', topics: [] },
    { title: '汇报发现', topics: [] },
  ];
  const snapshot = snapshotSchema.parse({
    plan: {
      title: '研究员面试',
      roleName: '用户研究员',
      summary: '先准备访谈。',
      bank: null,
      resumeExcerpt: null,
      jdExcerpt: null,
      areas,
    },
    bank: null,
    model: 'fake',
    promptRef: 'planner.outline@1#fake',
    sections: {
      generationId: '642c3fd3-d8cd-4207-8039-295dfe5a76ef',
      audit: 'failed',
      uncertain: ['研究结论是否要提供行动建议'],
      changes: {
        added: ['汇报发现'],
        changed: ['整理观察'],
        removed: ['整理旧材料'],
      },
      items: areas.map(({ title }, index) => ({
        title,
        duties: [title],
        priority: 'core',
        jdQuote: null,
        resumeQuote: null,
        status: ['pending', 'pending', 'failed'][index],
        requested: false,
      })),
    },
  });
  const curriculum = projectCurriculum(snapshot.plan, snapshot.bank, 'project');
  const html = renderToStaticMarkup(
    <GeneratedRoute
      projectId="project"
      snapshot={snapshot}
      areas={curriculum.areas}
      states={{}}
      growth={{ status: 'idle', added: 0 }}
    />,
  );
  expect(html).toContain('1 题可练');
  expect(html).toContain('可练 · 待补充');
  expect(html).toContain('优先准备');
  expect(html).not.toContain('补充新题');
  expect(html).toContain('准备失败');
  expect(html).toContain('重试查漏');
  expect(html).toContain('研究结论是否要提供行动建议');
  expect(html).toContain('整理旧材料');
  expect(html.match(/href="\/projects\/project\?skill=/g)).toHaveLength(1);
  const details = renderToStaticMarkup(
    <TopicDetails projectId="project" topic={curriculum.areas[0]!.topics[0]!} />,
  );
  expect(details).toContain('先复核访谈对象的原话。');
  expect(details).not.toMatch(/<details[^>]* open/);
});

it('labels the progress ring by core duties instead of generated exercises', () => {
  const html = renderToStaticMarkup(
    <CoreDutyRing
      duties={[
        { title: '核对材料', status: 'confirmed' },
        { title: '解释退件原因', status: 'needs_evidence' },
        { title: '安排交付', status: 'missing' },
      ]}
    />,
  );
  expect(html).toContain('路线共 3 项核心职责');
  expect(html).toContain('查看核心职责');
  expect(html).toContain('答过待补');
  expect(html).toContain('缺可练题');
});

it('shows the latest supplement and the selected exercise without expanding the route', () => {
  const topics = Array.from({ length: 9 }, (_, i) => ({
    ...topic,
    title: '练习 ' + (i + 1),
    practiceId: i > 4 ? 'added' + (i - 5) : undefined,
    expansion:
      i > 4
        ? {
            batch: i === 5 ? 1 : 2,
            angleId: 'general-verification',
            angleVersion: 1,
            difference: '本题需要核对实测结果。',
            checkedBy: {
              invocationId: 'd94bc646-c458-49dd-b549-19e52ae53b37',
              attempt: 1,
              promptRef: 'planner.growth@1#fake',
            },
          }
        : undefined,
  }));
  const snapshot = snapshotSchema.parse({
    plan: {
      title: '访谈',
      roleName: '用户研究员',
      summary: '先尝试再核对。',
      bank: null,
      resumeExcerpt: null,
      jdExcerpt: null,
      areas: [
        { title: '访谈准备', topics },
        { title: '整理观察', topics: [topic] },
      ],
    },
    bank: null,
    model: 'fake',
    promptRef: 'planner.outline@1#fake',
    sections: {
      generationId: '642c3fd3-d8cd-4207-8039-295dfe5a76ef',
      audit: 'ready',
      growth: { batch: 2, added: 3 },
      uncertain: [],
      items: ['访谈准备', '整理观察'].map((title) => ({
        title,
        duties: [title],
        priority: 'core',
        jdQuote: null,
        resumeQuote: null,
        status: 'ready',
        requested: false,
      })),
    },
  });
  const [area] = projectCurriculum(snapshot.plan, snapshot.bank, 'project').areas;
  const html = renderToStaticMarkup(
    <GeneratedRoute
      projectId="project"
      snapshot={snapshot}
      areas={[area!]}
      recommendedSkill="added0"
      states={{}}
      growth={{ status: 'ready', added: 3 }}
    />,
  );
  expect(html).toContain('补充新题');
  expect(html).toContain('已新增 3 题');
  const recent = html.match(/本次新增 3 题.*?<\/details>/)?.[0];
  expect(recent).toContain('skill=added1');
  expect(recent).toContain('skill=added2');
  expect(recent).toContain('skill=added3');
  expect(recent).not.toContain('skill=added0');
  expect(html).toContain('9 题可练');
  expect(html).toContain('查看另外 2 题');
  const [visible, collapsed] = html.split('查看另外 2 题');
  expect(visible).toContain('skill=added3');
  expect(visible).toMatch(/<a[^>]*aria-current="true"[^>]*skill=added0"/);
  expect(collapsed).toContain('skill=added1');
  expect(collapsed).toContain('skill=added2');
});

it('links to a new goal when the preparation job rejects the role', () => {
  const html = renderToStaticMarkup(
    <Planning
      id="project"
      goal="咖啡师"
      job={{ id: 'job', status: 'failed', lastError: 'internet_role_required' }}
    />,
  );
  expect(html).toContain('目前只支持互联网岗位');
  expect(html).toContain('href="/projects/new"');
  expect(html).not.toContain('重新生成');
});

it('labels a public-bank exercise and reveals its knowledge and source only in details', () => {
  const publicCard = {
    id: 'product.experiment',
    version: 2,
    family: 'product',
    title: '验证新功能效果',
    terms: ['新功能', '对照', '实验'],
    knowledge: '比较同一窗口内实验与对照的结果。',
    criteria: ['说出比较对象', '核对分组条件'],
    foundation: '怎样建立对照组？',
    experience: '你们用了什么对照？',
    extension: '如果分组后又有用户跨组，你会怎么解释结果？',
    scenario: '新功能只发给活跃用户，如何解释转化提升？',
    branches: [
      { when: '提到实验', ask: '随机分到两组的是谁？' },
      { when: '只看整体变化', ask: '变化还有哪些其他原因？' },
    ],
    pitfall: '活跃用户与全量用户的对比不能直接作因果结论。',
    sourceTitle: '实验方法手册',
    sourceVersion: '2026',
    sourceUrl: 'https://example.test/experiment',
    license: 'project-original',
  };
  const snapshot = snapshotSchema.parse({
    plan: {
      title: '产品准备',
      roleName: '产品经理',
      summary: '学习看产品变化。',
      bank: null,
      resumeExcerpt: null,
      jdExcerpt: null,
      areas: [
        { title: '实验', topics: [{ ...topic, format: 'foundation', publicCard }] },
        { title: '经历', topics: [topic] },
      ],
    },
    bank: null,
    model: 'fake',
    promptRef: 'planner.intake@1#fake',
  });
  const { areas } = projectCurriculum(snapshot.plan, snapshot.bank, 'project');
  const route = renderToStaticMarkup(
    <GeneratedRoute projectId="project" snapshot={snapshot} areas={areas} states={{}} />,
  );
  expect(route).toContain('专业基础');
  expect(route).not.toContain(publicCard.pitfall);
  const details = renderToStaticMarkup(
    <TopicDetails projectId="project" topic={areas[0]!.topics[0]!} />,
  );
  expect(details).toContain(publicCard.pitfall);
  expect(details).toContain(publicCard.knowledge);
  expect(details).toContain(publicCard.sourceUrl);
  for (const label of ['太偏', '重复', '答案存疑']) expect(details).toContain(label);
  expect(details).not.toMatch(/<details[^>]* open/);
});
