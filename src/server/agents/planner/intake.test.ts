import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadRoleConfig } from '../../content/load-role-config';
import { draftIntake, type IntakeDraft } from './intake';
import { matchIntake } from './intake-match';

const ctx = { evalRunId: 'scratch', recordCall: vi.fn() };
const draft: IntakeDraft = {
  title: '访谈和需求取舍',
  roleName: '用户研究员',
  summary: '先试一次追问，再给冲突的需求排序。',
  resumeExcerpt: null,
  jdExcerpt: null,
  areas: [
    {
      title: '访谈',
      topics: [
        {
          title: '追问一次含糊的表述',
          exercise: '用户说“经常不方便”，写下一个能了解具体经历的追问。',
          criteria: ['聚焦实际经历', '给受访者表达空间'],
        },
      ],
    },
    {
      title: '需求',
      topics: [
        {
          title: '选择先验证的需求',
          exercise: '两个受访者意见相反，说明先核实什么信息，再选一个需求进行验证。',
          criteria: ['说出仍缺少的信息', '说明验证选择的依据'],
        },
      ],
    },
  ],
};

it('drafts from the goal without a catalog and retains an original non-technical route', async () => {
  const fake = new FakeLLM({ 'planner.intake': [{ content: JSON.stringify(draft) }] });
  const calls = vi.spyOn(fake, 'complete');
  const generate = createModelAdapter(fake, 'fake').generateStructured;
  const input = { goal: '准备用户研究员面试', resume: '', jd: '' };
  const first = await draftIntake(input, ctx, undefined, generate);
  const bank = await loadRoleConfig('backend');
  const matched = await matchIntake(first.output, [bank], ctx, undefined, generate);
  expect(calls.mock.calls.map(([r]) => r.purpose)).toEqual(['planner.intake', 'planner.match']);
  expect(JSON.parse(calls.mock.calls[0]![0].messages[0]!.content)).toEqual(input);
  expect(calls.mock.calls[0]![0].system).not.toContain(bank.skills[0]!.topics[0]!.skillId);
  expect(matched.bank).toBeNull();
  expect(matched.plan.areas.flatMap((a) => a.topics)).toEqual(
    draft.areas.flatMap((a) => a.topics.map((t) => ({ ...t, catalogSkill: null }))),
  );
});

it('retains a direct skill question and its application in the same route area after matching', async () => {
  const input = {
    goal: '准备客户研究岗位面试，想先听课。',
    resume: '熟悉访谈提纲设计。',
    jd: '',
  };
  const concept = {
    title: '哪些问题可以临场调整',
    exercise: '半结构式访谈和结构化访谈在提问方式上有什么区别？',
    criteria: ['指出问题顺序能否调整', '说明出现新线索时可怎样追问'],
  };
  const route = {
    ...draft,
    areas: [{ ...draft.areas[0]!, topics: [concept, ...draft.areas[0]!.topics] }, draft.areas[1]!],
  };
  const llm = new FakeLLM({ 'planner.intake': [{ content: JSON.stringify(route) }] });
  const calls = vi.spyOn(llm, 'complete');
  const generate = createModelAdapter(llm, 'fake').generateStructured;
  const planned = await draftIntake(input, ctx, undefined, generate);
  const { plan } = await matchIntake(planned.output, [], ctx, undefined, generate);
  expect(JSON.parse(calls.mock.calls[0]![0].messages[0]!.content)).toEqual(input);
  expect(plan.areas[0]!.topics).toEqual(
    route.areas[0]!.topics.map((item) => ({ ...item, catalogSkill: null })),
  );
});

it('binds only valid references and does not replace an original exercise or its criteria', async () => {
  const bank = await loadRoleConfig('backend');
  const skillId = bank.skills[0]!.topics[0]!.skillId;
  const fake = new FakeLLM({
    'planner.match': [
      { content: JSON.stringify({ bank: 'backend', matches: [{ topicNumber: 3, skillId }] }) },
      { content: JSON.stringify({ bank: 'backend', matches: [{ topicNumber: 2, skillId }] }) },
    ],
  });
  const adapter = createModelAdapter(fake, 'fake');
  const topic = bank.skills[0]!.topics[0]!;
  const referenceTask = {
    title: topic.title,
    exercise: '比较两种可行的方法并说明适用条件。',
    criteria: bank.criteria.filter((c) => c.skillId === skillId).map((c) => c.description),
  };
  const tasks: IntakeDraft = {
    ...draft,
    roleName: bank.name,
    areas: [draft.areas[0]!, { title: '岗位实践', topics: [referenceTask] }],
  };
  const result = await matchIntake(tasks, [bank], ctx, undefined, adapter.generateStructured);
  expect(result.plan.areas[1]!.topics[0]).toEqual({ ...referenceTask, catalogSkill: skillId });
  expect(result.plan.areas[0]!.topics[0]?.catalogSkill).toBeNull();
  expect(result.bank).toBe(bank);
});
