import { expect, it } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import {
  planInterviewTopics,
  practiceTopic,
  recommendPracticeTopic,
  type InterviewPracticeRecord,
} from './interview-plan';

it.each(['backend', 'ai_app'])('plans distinct skills for %s', async (id) => {
  const role = await loadRoleConfig(id);
  const [first, second] = role.skills[0]!.topics;
  const selected = [
    { skillId: first!.skillId, skillTitle: first!.title, priority: 'low' as const },
    { skillId: second!.skillId, skillTitle: second!.title, priority: 'high' as const },
  ];
  expect(planInterviewTopics(role, selected, 1, 11)[0]?.skillIds).toEqual([second!.skillId]);
  const plan = planInterviewTopics(role, selected, 10, 11);
  expect(new Set(plan.flatMap((topic) => topic.skillIds)).size).toBe(10);
  expect(plan).toHaveLength(10);
  const small = { ...role, skills: [{ ...role.skills[0]!, topics: [first!] }] };
  expect(planInterviewTopics(small, [], 3, 0)).toHaveLength(1);
});

it.each(['backend', 'ai_app'])(
  'covers an unpracticed planned area before repeating an answered area in %s',
  async (id) => {
    const bank = await loadRoleConfig(id);
    const [first, adjacent] = bank.skills[0]!.topics;
    const other = bank.skills[1]!.topics[0]!;
    const role = { ...bank, skills: bank.skills.slice(0, 2) };
    const checklist = [first!, adjacent!, other].map(({ skillId, title }) => ({
      skillId,
      skillTitle: title,
      priority: 'high' as const,
    }));
    const memory = new Map([
      [
        first!.skillId,
        {
          sessions: 1,
          latest: 30,
          status: 'unverified' as const,
          questions: ['同一判断怎么区分？'],
        },
      ],
    ]);
    const plan = planInterviewTopics(role, checklist, 3, 0, {
      memory,
      routeOnly: true,
      routeAreas: new Map([
        [first!.skillId, 'first'],
        [adjacent!.skillId, 'first'],
        [other.skillId, 'second'],
      ]),
    });
    expect(plan[0]?.skillIds).toEqual([adjacent!.skillId]);
    expect(plan[1]?.skillIds).toEqual([other.skillId]);
    expect(plan[2]?.skillIds).toEqual([first!.skillId]);
    expect(plan[2]?.practice).toMatchObject({
      approach: 'different_judgment',
      recentQuestions: ['同一判断怎么区分？'],
    });

    const practicedRoute = new Map(
      checklist.map(({ skillId }) => [
        skillId,
        { sessions: 1, latest: 30, status: 'unverified' as const, questions: ['已练过本项。'] },
      ]),
    );
    const full = planInterviewTopics(role, checklist, 2, 0, { memory: practicedRoute });
    const plannedSkills = full.flatMap(({ skillIds }) => skillIds);
    expect(plannedSkills).toContain(other.skillId);
    expect(plannedSkills.some((id) => [first!.skillId, adjacent!.skillId].includes(id))).toBe(true);
  },
);

it('uses the whole mixed route and its own areas when the role has no bank', async () => {
  const skill = (field: string, topic: string, title: string) => ({
    skillId: 'open.' + field + '.' + topic,
    title,
  });
  const backend = skill('backend', 'orders', '订单接口的幂等边界');
  const ai = skill('agent', 'tools', '工具调用的超时恢复');
  const finance = skill('finance', 'periods', '月末收入的确认时点');
  const library = await loadRoleConfig('backend');
  const role = {
    ...library,
    roleId: 'open',
    name: '订单自动化和财务',
    criteria: [],
    questionTemplates: [],
    skills: [backend, ai, finance].map((entry, index) => ({
      areaId: 'practice' + index,
      title: entry.title,
      topics: [entry],
    })),
  };
  const checklist = [backend, ai, finance].map((entry) => ({
    skillId: entry.skillId,
    skillTitle: entry.title,
    priority: 'high' as const,
  }));
  const memory = new Map([
    [
      backend.skillId,
      { sessions: 1, latest: 30, status: 'unverified' as const, questions: ['什么时候允许重试？'] },
    ],
  ]);
  expect(
    new Set(planInterviewTopics(role, checklist, 2, 0, { memory }).map(({ focus }) => focus)),
  ).toEqual(new Set([ai.title, finance.title]));
});

it('changes the angle only according to the type of verified evidence', () => {
  const skill = { skillId: 'open.practice1.topic1', title: '识别跨期收入' };
  const history = { sessions: 1, latest: 30, questions: ['何时确认收入？'] };
  expect(practiceTopic(skill, { ...history, status: 'demonstrated' }).practice?.approach).toBe(
    'apply',
  );
  expect(practiceTopic(skill, { ...history, status: 'studied' }).practice?.approach).toBe('apply');
  expect(
    practiceTopic(skill, { ...history, status: 'unverified', recentLessonAt: 31 }).practice
      ?.approach,
  ).toBe('apply');
  expect(
    practiceTopic(skill, { ...history, status: 'gap_found', issueType: 'knowledge_gap' }).practice
      ?.approach,
  ).toBe('clarify_foundation');
  expect(
    practiceTopic(skill, { ...history, status: 'gap_found', issueType: 'unclear_expression' })
      .practice?.approach,
  ).toBe('explain');
  expect(practiceTopic(skill, { ...history, status: 'unverified' }).practice?.approach).toBe(
    'different_judgment',
  );
});

it('recommends the next open topic after a retake even when its short lesson is newer', async () => {
  const role = await loadRoleConfig('backend');
  const [first, second] = role.skills[0]!.topics;
  const checklist = [first!, second!].map(({ skillId, title }) => ({
    skillId,
    skillTitle: title,
    priority: 'high' as const,
  }));
  const progress = {
    sessions: 1,
    latest: 10,
    questions: ['缓存旧值什么时候消失？'],
    recentLessonAt: 20,
    status: 'reassessed' as const,
  };
  const record = new Map<string, InterviewPracticeRecord>([[first!.skillId, progress]]);

  expect(recommendPracticeTopic(role, checklist, record)?.skillIds).toEqual([second!.skillId]);
  expect(recommendPracticeTopic(role, checklist.slice(0, 1), record)?.skillIds).toEqual([
    first!.skillId,
  ]);

  record.set(first!.skillId, { ...progress, status: 'gap_found', gapAt: 30 });
  expect(recommendPracticeTopic(role, checklist, record)?.skillIds).toEqual([first!.skillId]);
});

it('keeps an empty explicitly scoped route empty', async () => {
  const role = await loadRoleConfig('backend');
  expect(planInterviewTopics(role, [], 3, 0, { routeOnly: true })).toEqual([]);
});

it('prioritizes a new job duty before a related exercise in another study area', async () => {
  const bank = await loadRoleConfig('backend');
  const [first, second, third] = bank.skills[0]!.topics;
  const [measure, diagnose, communicate] = [first!, second!, third!];
  const role = {
    ...bank,
    skills: [measure, diagnose, communicate].map((skill, index) => ({
      areaId: `practice${index}`,
      title: skill.title,
      topics: [skill],
    })),
  };
  const route = [
    { skillId: measure.skillId, skillTitle: '整理访谈记录', duty: '分析访谈', priority: 'high' },
    { skillId: diagnose.skillId, skillTitle: '归纳访谈线索', duty: '分析访谈', priority: 'high' },
    {
      skillId: communicate.skillId,
      skillTitle: '解释结论限制',
      duty: '汇报研究结果',
      priority: 'medium',
    },
  ] as const;
  const options = { routeOnly: true };
  for (let seed = 0; seed < 6; seed++) {
    const plan = planInterviewTopics(role, route, 3, seed, options);
    expect(plan.slice(0, 2).flatMap((topic) => topic.skillIds)).toContain(communicate.skillId);
    expect(plan.flatMap((topic) => topic.skillIds)).toHaveLength(3);
  }
  const memory = new Map([
    [measure.skillId, { sessions: 1, latest: 30, status: 'unverified' as const, questions: [] }],
  ]);
  expect(planInterviewTopics(role, route, 1, 0, { ...options, memory })[0]?.skillIds).toEqual([
    communicate.skillId,
  ]);
});

it('reserves room for a new JD responsibility even when two labels describe the same passage', async () => {
  const bank = await loadRoleConfig('backend');
  const skills = bank.skills[0]!.topics.slice(0, 3);
  const items = skills.map(({ skillId }, index) => ({
    skillId,
    skillTitle: ['策划活动', '拟定活动方案', '复核支付凭据'][index]!,
    duty: ['推广策划', '线下活动安排', '费用审核'][index]!,
    priority: index === 2 ? ('medium' as const) : ('high' as const),
    jobSpan: index === 2 ? { charStart: 24, charEnd: 32 } : { charStart: 2 + index, charEnd: 17 },
  }));
  for (let seed = 0; seed < 6; seed++) {
    const plan = planInterviewTopics(bank, items, 2, seed, { routeOnly: true });
    expect(plan.map((t) => t.focus)).toContain('复核支付凭据');
  }
});

it('prefers another clause in a long JD excerpt over reusing an identical excerpt', async () => {
  const bank = await loadRoleConfig('backend');
  const skills = bank.skills[0]!.topics.slice(0, 4);
  const items = skills.map(({ skillId }, index) => ({
    skillId,
    skillTitle: ['设计研究', '汇报数据', '讲解研究报告', '招募受访者'][index]!,
    duty: ['制定研究计划', '结果汇报', '面向团队讲解结果', '招募受访者'][index]!,
    priority: index === 3 ? ('low' as const) : ('high' as const),
    jobSpan: [
      { charStart: 0, charEnd: 18 },
      { charStart: 20, charEnd: 32 },
      { charStart: 20, charEnd: 32 },
      { charStart: 10, charEnd: 18 },
    ][index]!,
  }));
  for (let seed = 0; seed < 12; seed++) {
    const plan = planInterviewTopics(bank, items, 3, seed, { routeOnly: true });
    expect(plan.map((topic) => topic.focus)).toContain('招募受访者');
  }
});

it('prefers a second angle that adds JD text over one contained in an earlier quote', async () => {
  const bank = await loadRoleConfig('backend');
  const items = bank.skills[0]!.topics.slice(0, 4).map(({ skillId }, index) => ({
    skillId,
    skillTitle: ['安排会场', '收集报名', '划分场地', '联系候补人员'][index]!,
    duty: index % 2 ? '报名管理' : '会场安排',
    priority: index < 2 ? ('high' as const) : ('low' as const),
    jobSpan: [
      { charStart: 0, charEnd: 14 },
      { charStart: 16, charEnd: 22 },
      { charStart: 6, charEnd: 14 },
      { charStart: 16, charEnd: 32 },
    ][index]!,
  }));
  for (let seed = 0; seed < 12; seed++) {
    const plan = planInterviewTopics(bank, items, 3, seed, { routeOnly: true });
    expect(plan.map((topic) => topic.focus)).toContain('联系候补人员');
  }
});

it('chooses fresh core duties, reserves a pinned topic, and keeps HR evidence separate', async () => {
  const role = await loadRoleConfig('backend');
  const parts = ['A', 'B', 'C', 'D', 'E', 'F'];
  const pool = parts.map((skillId) => ({ skillId, title: skillId }));
  const scoped = { ...role, skills: [{ areaId: 'one', title: '专项', topics: pool }] };
  const route = pool.map(({ skillId }) => ({
    skillId,
    skillTitle: skillId,
    priority: 'high' as const,
    duty: skillId === 'D' ? 'A' : skillId,
    core: !['E', 'F'].includes(skillId),
    personal: skillId === 'F',
    routeExercise: '怎样核对这项任务的结果？',
  }));
  const memory = new Map([
    ['A', { sessions: 1, latest: 1, status: 'demonstrated' as const, questions: ['做过的判断？'] }],
  ]);
  const plan = planInterviewTopics(scoped, route, 3, 0, {
    memory,
    session: { round: 'combined', minutes: 30 },
  });
  expect(new Set(plan.map((t) => t.focus))).toEqual(new Set(['B', 'C', 'F']));
  expect(plan.at(-1)?.practice?.personalSkillId).toBe('F');
  const hr = planInterviewTopics(scoped, route, 3, 0, { session: { round: 'hr', minutes: 15 } });
  expect(hr.map((t) => t.angle)).toEqual(['motivation', 'collaboration', 'adaptation']);
  expect(
    hr.every((t) => t.contextSkillId && !t.skillIds.length && !t.practice?.routeExercise),
  ).toBe(true);
  const long = planInterviewTopics(scoped, route, 12, 0, {
    memory,
    session: { round: 'professional', minutes: 60 },
  });
  expect(long).toHaveLength(6);
  expect(long.find((t) => t.focus === 'C')?.practice?.recentQuestions).toContain('做过的判断？');
  expect(long.find((t) => t.focus === 'D')?.practice?.recentQuestions).toContain('做过的判断？');
});

it('keeps a specialty inside its selected area and automatically rotates equally useful areas', async () => {
  const bank = await loadRoleConfig('ai_app');
  const role = {
    ...bank,
    skills: ['first', 'next'].map((areaId) => ({
      areaId,
      title: areaId,
      topics: [1, 2, 3].map((i) => ({ skillId: areaId + i, title: areaId + i })),
    })),
  };
  const memory = new Map([
    ['first1', { sessions: 1, latest: 1, status: 'unverified' as const, questions: [] }],
  ]);
  const session = { round: 'manager' as const, minutes: 15 as const };
  const automatic = planInterviewTopics(role, [], 3, 0, { session, memory });
  expect(automatic.every((t) => t.focus.startsWith('next'))).toBe(true);
  expect(automatic.map((t) => t.angle)).toEqual(['ownership', 'outcome', 'tradeoff']);
  const manual = planInterviewTopics(role, [], 3, 0, {
    session: { ...session, areaId: 'first' },
    memory,
  });
  expect(manual.every((t) => t.focus.startsWith('first'))).toBe(true);
  expect(
    planInterviewTopics(role, [], 3, 0, { session: { ...session, areaId: 'unknown' } }),
  ).toEqual([]);
});

it('makes related tasks adjacent without moving the opener or losing early core responsibilities', async () => {
  const bank = await loadRoleConfig('backend');
  const role = {
    ...bank,
    skills: ['Handover', 'Inventory', 'Support'].map((areaId) => ({
      areaId,
      title: areaId,
      topics: [1, 2, 3].map((i) => ({ skillId: areaId + i, title: areaId + i })),
    })),
  };
  const route = role.skills.flatMap(({ topics }) =>
    topics.map(({ skillId, title }) => ({
      skillId,
      skillTitle: title,
      priority: 'high' as const,
      core: true,
      duty: skillId,
    })),
  );
  const round = 'professional' as const;
  const original = planInterviewTopics(role, route, 9, 0, { session: { round } });
  const grouped = planInterviewTopics(role, route, 9, 0, {
    session: { round, minutes: 45 },
  });
  const transitions = (topics: typeof original) =>
    topics.slice(1).filter((topic, i) => topic.focus.slice(0, -1) !== topics[i]!.focus.slice(0, -1))
      .length;
  expect(grouped[0]).toEqual(original[0]);
  for (const checkpoint of [3, 6, 9])
    expect(new Set(grouped.slice(0, checkpoint))).toEqual(new Set(original.slice(0, checkpoint)));
  expect(transitions(grouped)).toBeLessThan(transitions(original));
});

it('prioritizes an unasked review criterion for practice expansion and a verified gap in review mode', async () => {
  const bank = await loadRoleConfig('backend');
  const [a, b] = bank.skills[0]!.topics;
  const role = {
    ...bank,
    skills: [{ ...bank.skills[0]!, topics: [a!, b!] }],
  };
  const criteria = role.criteria.filter((c) => c.skillId === a!.skillId && !c.deprecated);
  const previous = {
    sessions: 1,
    latest: 0,
    questions: ['前一场的问题？'],
    status: 'unverified' as const,
  };
  const memory = new Map<string, InterviewPracticeRecord>([
    [a!.skillId, { ...previous, askedCriterionIds: [criteria[0]!.criterionId] }],
    [
      b!.skillId,
      {
        ...previous,
        askedCriterionIds: role.criteria
          .filter((c) => c.skillId === b!.skillId)
          .map((c) => c.criterionId),
        status: 'gap_found',
      },
    ],
  ]);
  expect(
    planInterviewTopics(role, [], 1, 0, {
      memory,
      session: { round: 'professional', intent: 'expand' },
    })[0]?.practice,
  ).toMatchObject({
    criterionId: criteria[1]!.criterionId,
    newScenario: true,
  });
  expect(
    planInterviewTopics(role, [], 1, 0, {
      memory,
      session: { round: 'professional', intent: 'review' },
    })[0]?.skillIds,
  ).toEqual([b!.skillId]);
});

it('plans a different situation after every known point has been asked', async () => {
  const bank = await loadRoleConfig('ai_app');
  const skill = bank.skills[0]!.topics[0]!;
  const role = { ...bank, skills: [{ ...bank.skills[0]!, topics: [skill] }] };
  const session = { round: 'combined' as const, minutes: 60 as const };
  const first = planInterviewTopics(role, [], 1, 0, { session })[0]!;
  const next = planInterviewTopics(role, [], 1, 0, {
    session,
    memory: new Map([
      [
        skill.skillId,
        {
          sessions: 1,
          latest: 0,
          questions: ['上次是怎么做的？'],
          status: 'unverified',
          askedCriterionIds: role.criteria.map((criterion) => criterion.criterionId),
        },
      ],
    ]),
  })[0]!;
  expect(first.practice).not.toHaveProperty('newScenario');
  expect(next.practice).toMatchObject({ newScenario: true, approach: 'different_judgment' });
  expect(next.practice).not.toHaveProperty('criterionId');
  expect(next.skillIds).toEqual(first.skillIds);
  expect(next.angle).not.toBe(first.angle);
});

it('balances professional questions by available evidence and protects time for hands-on work', async () => {
  const role = await loadRoleConfig('backend');
  const formats = [
    'scenario',
    'scenario',
    'scenario',
    'scenario',
    'task',
    'foundation',
    'foundation',
    'experience',
    'experience',
  ] as const;
  const route = role.skills
    .flatMap((a) => a.topics)
    .slice(0, formats.length)
    .map(({ skillId, title }, i) => ({
      skillId,
      skillTitle: title,
      priority: 'medium' as const,
      duty: '目标' + i,
      format: formats[i],
      resumeLinked: formats[i] === 'experience',
    }));
  const plan = planInterviewTopics(role, route, 6, 0, {
    routeOnly: true,
    session: { round: 'professional', minutes: 30 },
  });
  const kinds = plan.map((t) => t.practice?.format);
  expect(kinds[0]).toBe('experience');
  expect(kinds.filter((k) => k === 'foundation')).toHaveLength(2);
  expect(kinds.slice(3)).toContain('task');
  const extra = planInterviewTopics(role, route, 6, 0, {
    routeOnly: true,
    session: { round: 'professional', minutes: 30 },
    reserveTopics: 2,
  });
  expect(extra.slice(0, 6)).toEqual(plan);
  expect(extra).toHaveLength(8);
  expect(new Set(extra.flatMap((t) => t.skillIds)).size).toBe(8);
  const hr = planInterviewTopics(role, route, 3, 0, {
    routeOnly: true,
    session: { round: 'hr', minutes: 30 },
  });
  expect(hr.every((t) => !t.practice?.format)).toBe(true);
});
