import type { InterviewSettings } from '../../lib/interviews';
import type { PrepItem } from '../../lib/prep-checklist';
import type { IssueType, SkillProgress } from '../../lib/review-status';
import type { RoleConfig } from '../content/role-config';
import type { InterviewTopic } from './interview-state';

export interface InterviewPracticeRecord {
  sessions: number;
  latest: number;
  questions: readonly string[];
  status: SkillProgress['status'];
  issueType?: IssueType | null;
  recentLessonAt?: number;
  gapAt?: number;
}

export type RouteItem = Pick<PrepItem, 'skillId' | 'skillTitle' | 'priority'> & {
  routeExercise?: string;
};
type Skill = RoleConfig['skills'][number]['topics'][number];

export function practiceTopic(
  skill: Pick<Skill, 'skillId' | 'title'> & { routeExercise?: string },
  record?: InterviewPracticeRecord,
  personal = false,
): InterviewTopic {
  let approach: NonNullable<InterviewTopic['practice']>['approach'] = 'baseline';
  if (record?.status === 'gap_found') {
    approach = record.issueType === 'knowledge_gap' ? 'clarify_foundation' : 'explain';
  } else if (
    ['demonstrated', 'reassessed', 'studied'].includes(record?.status ?? '') ||
    (record?.recentLessonAt ?? 0) > (record?.latest ?? 0)
  ) {
    approach = 'apply';
  } else if (record?.questions.length) {
    approach = 'different_judgment';
  }
  return {
    focus: skill.title,
    skillIds: personal ? [] : [skill.skillId],
    practice: {
      approach,
      recentQuestions: [...new Set(record?.questions)].slice(0, 5),
      ...(skill.routeExercise && { routeExercise: skill.routeExercise }),
      ...(personal && { personalSkillId: skill.skillId }),
    },
  };
}

export function planInterviewTopics(
  role: RoleConfig,
  checklist: readonly RouteItem[],
  count: InterviewSettings['mainQuestionCount'],
  seed: number,
  {
    memory = new Map<string, InterviewPracticeRecord>(),
    routeAreas = new Map<string, string>(),
    routeOnly = false,
  } = {},
): InterviewTopic[] {
  const priority = { high: 0, medium: 1, low: 2 };
  const route = new Map(checklist.map((item) => [item.skillId, item]));
  const candidates = role.skills.flatMap(({ areaId, topics }) =>
    topics
      .filter((skill) => !skill.deprecated)
      .map((skill) => ({
        skill,
        area: routeAreas.get(skill.skillId) ?? areaId,
        planned: route.get(skill.skillId),
        record: memory.get(skill.skillId),
      })),
  );
  const pool =
    routeOnly && candidates.some(({ planned }) => planned)
      ? candidates.filter(({ planned }) => planned)
      : candidates;
  const remaining = pool.filter(
    ({ skill }, index, all) =>
      all.findIndex((candidate) => candidate.skill.skillId === skill.skillId) === index,
  );
  const areaCount = new Map<string, number>();
  const plan: InterviewTopic[] = [];
  while (plan.length < count && remaining.length) {
    const ranked = remaining.map((candidate, index) => ({
      ...candidate,
      index,
      // A practiced route area still deserves a slot before unrelated bank topics.
      uncoveredRouteArea: !!candidate.planned && !areaCount.has(candidate.area),
    }));
    ranked.sort((a, b) => {
      const routeCoverage = Number(b.uncoveredRouteArea) - Number(a.uncoveredRouteArea);
      const coverage = (areaCount.get(a.area) ?? 0) - (areaCount.get(b.area) ?? 0);
      const relevance = Number(!a.planned) - Number(!b.planned);
      const frequency = (a.record?.sessions ?? 0) - (b.record?.sessions ?? 0);
      const gap =
        Number(b.record?.status === 'gap_found') - Number(a.record?.status === 'gap_found');
      const importance =
        priority[a.planned?.priority ?? 'low'] - priority[b.planned?.priority ?? 'low'];
      const recency = (a.record?.latest ?? 0) - (b.record?.latest ?? 0);
      const offset = (index: number) =>
        (index + remaining.length - (seed % remaining.length)) % remaining.length;
      return (
        routeCoverage ||
        coverage ||
        frequency ||
        relevance ||
        gap ||
        importance ||
        recency ||
        offset(a.index) - offset(b.index)
      );
    });
    const pick = ranked[0]!;
    remaining.splice(pick.index, 1);
    areaCount.set(pick.area, (areaCount.get(pick.area) ?? 0) + 1);
    plan.push(
      practiceTopic(
        {
          ...pick.skill,
          title: pick.planned?.skillTitle ?? pick.skill.title,
          routeExercise: pick.planned?.routeExercise,
        },
        pick.record,
      ),
    );
  }
  // Small role packs can still use every configured slot for a fresh, role-related question.
  while (plan.length < count)
    plan.push({
      focus: role.name + '岗位中尚未讨论的知识或应用',
      skillIds: [],
      practice: { approach: 'different_judgment', recentQuestions: [] },
    });
  return plan;
}

export function hasNewLesson(progress?: InterviewPracticeRecord) {
  return (progress?.recentLessonAt ?? 0) > (progress?.latest ?? 0);
}

export function recommendPracticeTopic(
  role: RoleConfig,
  checklist: readonly RouteItem[],
  record: Map<string, InterviewPracticeRecord>,
  routeAreas?: Map<string, string>,
) {
  const candidates = checklist.length
    ? checklist
    : role.skills.flatMap(({ topics }) =>
        topics
          .filter((topic) => !topic.deprecated)
          .map(({ skillId, title }) => ({ skillId, skillTitle: title, priority: 'high' as const })),
      );
  const remaining = candidates.filter(
    ({ skillId }) => record.get(skillId)?.status !== 'reassessed',
  );
  const pool = remaining.length ? remaining : candidates;
  const pending = pool.filter(({ skillId }) => {
    const progress = record.get(skillId);
    // Recently observed gaps and recently completed lessons get priority within the remaining pool.
    return (progress?.gapAt ?? 0) > (progress?.latest ?? 0) || hasNewLesson(progress);
  });
  return planInterviewTopics(role, pending.length ? pending : pool, 1, 0, {
    memory: record,
    routeAreas,
    routeOnly: true,
  })[0];
}
