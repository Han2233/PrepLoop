import type { InterviewSettings } from '../../lib/interviews';
import type { PrepItem } from '../../lib/prep-checklist';
import type { RoleConfig } from '../content/role-config';
import type { InterviewTopic } from './interview-state';

export function planInterviewTopics(
  role: RoleConfig,
  checklist: Pick<PrepItem, 'skillId' | 'skillTitle' | 'priority'>[],
  count: InterviewSettings['mainQuestionCount'],
  seed: number,
): InterviewTopic[] {
  const priority = { high: 0, medium: 1, low: 2 };
  const plan = [...checklist]
    .sort((a, b) => priority[a.priority] - priority[b.priority])
    .slice(0, Math.min(count, 2))
    .map((item) => ({ focus: item.skillTitle, skillIds: [item.skillId] }));
  const picked = new Set(plan.flatMap((topic) => topic.skillIds));
  // Take one skill per area per pass to cover breadth before going deeper.
  const areas = role.skills.map((_, i) => {
    const area = role.skills[(i + seed) % role.skills.length]!;
    const available = area.topics.filter((t) => !t.deprecated && !picked.has(t.skillId));
    const start = available.length ? seed % available.length : 0;
    return [...available.slice(start), ...available.slice(0, start)];
  });
  for (let pass = 0; plan.length < count && areas.some((area) => pass < area.length); pass++) {
    for (const area of areas) {
      const skill = area[pass];
      if (skill) plan.push({ focus: skill.title, skillIds: [skill.skillId] });
      if (plan.length === count) break;
    }
  }
  // Small future role packs may run out of named skills; the interviewer can ask original questions.
  while (plan.length < count)
    plan.push({ focus: role.name + '岗位中尚未讨论的知识或应用', skillIds: [] });
  return plan;
}
