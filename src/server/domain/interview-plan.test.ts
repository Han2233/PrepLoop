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
