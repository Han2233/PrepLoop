import { expect, it } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { planInterviewTopics } from './interview-plan';

it.each(['backend', 'ai_app'])(
  'plans the selected number of distinct skills for %s',
  async (id) => {
    const role = await loadRoleConfig(id);
    const [first, second] = role.skills[0]!.topics;
    const selected = [
      { skillId: first!.skillId, skillTitle: first!.title, priority: 'low' as const },
      { skillId: second!.skillId, skillTitle: second!.title, priority: 'high' as const },
    ];
    expect(planInterviewTopics(role, selected, 1, 11)).toEqual([
      { focus: second!.title, skillIds: [second!.skillId] },
    ]);
    const plan = planInterviewTopics(role, selected, 10, 11);
    expect(new Set(plan.flatMap((topic) => topic.skillIds)).size).toBe(10);
    expect(plan).toHaveLength(10);
    const small = { ...role, skills: [{ ...role.skills[0]!, topics: [first!] }] };
    expect(planInterviewTopics(small, [], 3, 0)).toHaveLength(3);
  },
);
