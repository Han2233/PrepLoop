import type { ExerciseFormat } from '../../lib/exercise-format';
import type { PublicCard } from './public-card';
import type { SessionOptions } from '../../lib/interview-session';
import type { InterviewSettings } from '../../lib/interviews';
import type { PrepItem } from '../../lib/prep-checklist';
import type { IssueType, SkillProgress } from '../../lib/review-status';
import type { RoleConfig } from '../content/role-config';
import type { InterviewTopic } from './interview-state';

export interface InterviewPracticeRecord {
  sessions: number;
  latest: number;
  questions: readonly string[];
  askedCriterionIds?: readonly string[];
  status: SkillProgress['status'];
  issueType?: IssueType | null;
  recentLessonAt?: number;
  gapAt?: number;
}

type JobSpan = Pick<PrepItem['evidence'][number], 'charStart' | 'charEnd'>;

export type RouteItem = Pick<PrepItem, 'skillId' | 'skillTitle' | 'priority'> & {
  routeExercise?: string;
  format?: ExerciseFormat;
  taskBrief?: string;
  publicCard?: PublicCard;
  allowHandoff?: boolean;
  incidental?: boolean;
  personal?: boolean;
  duty?: string;
  core?: boolean;
  resumeLinked?: boolean;
  jobSpan?: JobSpan;
};
type Skill = RoleConfig['skills'][number]['topics'][number];

export function practiceTopic(
  skill: Pick<Skill, 'skillId' | 'title'> &
    Pick<RouteItem, 'routeExercise' | 'format' | 'publicCard' | 'allowHandoff' | 'taskBrief'>,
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
      ...(skill.format && { format: skill.format }),
      ...(skill.taskBrief && { taskBrief: skill.taskBrief }),
      ...(skill.publicCard && { publicCard: skill.publicCard }),
      ...(skill.allowHandoff && { allowHandoff: true as const }),
      ...(skill.routeExercise && { routeExercise: skill.routeExercise }),
      ...(personal && { personalSkillId: skill.skillId }),
    },
  };
}

type Angle = NonNullable<InterviewTopic['angle']>;
const perspectives: Record<SessionOptions['round'], Angle[]> = {
  hr: ['motivation', 'collaboration', 'adaptation', 'expectations', 'reflection', 'experience'],
  manager: ['ownership', 'outcome', 'tradeoff', 'collaboration', 'scenario', 'reflection'],
  professional: ['practice', 'diagnosis', 'scenario', 'tradeoff', 'experience', 'outcome'],
  project_deep_dive: ['experience', 'ownership', 'tradeoff', 'outcome', 'scenario'],
  combined: [
    'experience',
    'practice',
    'scenario',
    'ownership',
    'diagnosis',
    'tradeoff',
    'reflection',
  ],
};

function withPerspective(topic: InterviewTopic, session: SessionOptions, index: number) {
  const angles = perspectives[session.round];
  const angle = angles[index % angles.length]!;
  if (session.round !== 'hr') return { ...topic, angle };
  // A job task can ground a conversation without being the skill assessed.
  return {
    focus: topic.focus,
    angle,
    skillIds: [],
    contextSkillId: topic.skillIds[0] ?? topic.practice?.personalSkillId,
    practice: {
      approach: 'baseline' as const,
      recentQuestions: topic.practice?.recentQuestions ?? [],
    },
  };
}

interface PlanOptions {
  memory?: Map<string, InterviewPracticeRecord>;
  routeAreas?: Map<string, string>;
  routeOnly?: boolean;
  session?: SessionOptions;
  reserveTopics?: number;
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
    session,
    reserveTopics = 0,
  }: PlanOptions = {},
): InterviewTopic[] {
  const priority = { high: 0, medium: 1, low: 2 };
  const relevantHistory = [...memory.values()].some((record) => record.questions.length > 0);
  const intent =
    session && session.round !== 'hr' && session.minutes !== 5
      ? (session.intent ?? (relevantHistory ? 'expand' : undefined))
      : undefined;
  const route = new Map(checklist.map((item) => [item.skillId, item]));
  const candidates = role.skills.flatMap(({ areaId, topics }) =>
    topics
      .filter((skill) => !skill.deprecated)
      .map((skill) => ({
        skill,
        area: routeAreas.get(skill.skillId) ?? areaId,
        planned: route.get(skill.skillId),
        record: memory.get(skill.skillId),
        unaskedCriterion: role.criteria.find((criterion) => {
          if (criterion.deprecated || criterion.skillId !== skill.skillId) return false;
          if (
            route.get(skill.skillId)?.routeExercise &&
            !/^\.(practice-)?check[1-9]\d*$/.test(criterion.criterionId.slice(skill.skillId.length))
          )
            return false;
          return !memory.get(skill.skillId)?.askedCriterionIds?.includes(criterion.criterionId);
        })?.criterionId,
      })),
  );
  let pool = routeOnly ? candidates.filter(({ planned }) => planned) : candidates;
  const professional = session?.round === 'professional' || session?.round === 'combined';
  if (professional) pool = pool.filter((c) => !c.planned?.incidental);
  if (session?.minutes === 15) {
    const areas = [...new Set(pool.map((c) => c.area))].map((area) => {
      const items = pool.filter((c) => c.area === area);
      return {
        area,
        capacity: Math.min(count, items.length),
        fresh: items.filter((c) => !c.record?.sessions && c.planned?.core !== false).length,
        attempts: items.reduce((n, c) => n + (c.record?.sessions ?? 0), 0),
      };
    });
    areas.sort((a, b) => b.capacity - a.capacity || a.attempts - b.attempts || b.fresh - a.fresh);
    const selected = session.areaId ?? areas[0]?.area;
    pool = pool.filter((c) => c.area === selected);
  }
  const remaining = pool.filter(
    ({ skill }, index, all) =>
      all.findIndex((candidate) => candidate.skill.skillId === skill.skillId) === index,
  );
  const areaCount = new Map<string, number>();
  const usedSpans: JobSpan[] = [];
  const hasJobEvidence = remaining.some(({ planned }) => planned?.jobSpan);
  function requirementPriority(item?: RouteItem) {
    if (item?.personal && hasJobEvidence) return 3;
    const span = item?.jobSpan;
    if (!span) return 0;
    // A longer excerpt can include another duty. Prefer new text, then a distinct
    // clause, before reusing exactly the same evidence under another label.
    let priority = 3;
    for (const previous of usedSpans) {
      if (span.charStart === previous.charStart && span.charEnd === previous.charEnd) return 0;
      if (span.charStart >= previous.charStart && span.charEnd <= previous.charEnd) priority = 1;
      else if (span.charStart < previous.charEnd && span.charEnd > previous.charStart)
        priority = Math.min(priority, 2);
    }
    return priority;
  }
  const dutyCount = new Map<string, number>();
  const dutyHistory = new Map<string, number>();
  for (const { planned, record } of remaining) {
    if (!planned?.duty) continue;
    dutyHistory.set(planned.duty, (dutyHistory.get(planned.duty) ?? 0) + (record?.sessions ?? 0));
  }
  const plan: InterviewTopic[] = [];
  const plannedAreas: string[] = [];
  while (plan.length < count + reserveTopics && remaining.length) {
    const chosenCards = new Set(plan.flatMap((t) => t.practice?.publicCard?.id ?? []));
    const chosenQuestions = new Set(plan.flatMap((t) => t.practice?.routeExercise ?? []));
    const ranked = remaining.map((candidate, index) => ({
      ...candidate,
      index,
      requirementPriority: requirementPriority(candidate.planned),
      // A practiced route area still deserves a slot before unrelated bank topics.
      uncoveredRouteArea: !!candidate.planned && !areaCount.has(candidate.area),
    }));
    if (plan.length >= count) {
      for (let i = ranked.length - 1; i >= 0; i--) {
        const { planned, skill } = ranked[i]!;
        if (
          (planned?.publicCard && chosenCards.has(planned.publicCard.id)) ||
          (planned?.routeExercise && chosenQuestions.has(planned.routeExercise)) ||
          plan.some((t) => t.focus === (planned?.skillTitle ?? skill.title))
        )
          ranked.splice(i, 1);
      }
      if (!ranked.length) break;
    }
    const reservePersonal =
      session &&
      session.round !== 'hr' &&
      count >= 3 &&
      plan.length === count - 1 &&
      !plan.some((t) => t.practice?.personalSkillId);
    // Work from the actual pool. Never turn an unrelated task into a coding
    // question, or an ungrounded scenario into an assertion about a résumé.
    const typed = professional && ranked.some((c) => c.planned?.format);
    const n = plan.length;
    const used = (format: ExerciseFormat) =>
      plan.filter((t) => t.practice?.format === format).length;
    const taskDue = count >= 6 && n >= Math.floor(count * 0.65) && !used('task');
    function preference(item: (typeof ranked)[number]) {
      const t = item.planned;
      if (!typed || intent === 'review' || t?.personal) return 0;
      if (!t?.format) return 7;
      if (t.format === 'task') return taskDue ? -4 : 8;
      if (!n && t.format === 'experience' && t.resumeLinked) return -3;
      if (t.format === 'experience' && !t.resumeLinked) return 3;
      // Prefer an underrepresented mode. Foundation is available without a project.
      const target = t.format === 'foundation' ? 0.43 : t.format === 'experience' ? 0.34 : 0.23;
      return used(t.format) - target * (n + 1);
    }
    function rank(item: (typeof ranked)[number]) {
      if (!session) return 0;
      const { planned, record } = item;
      if (reservePersonal && planned?.personal && !record?.sessions) return -1;
      if (planned?.personal) return record?.sessions ? 6 : 3;
      const duty = planned?.duty;
      const used = duty ? dutyCount.has(duty) : false;
      const prior = duty ? dutyHistory.get(duty) : record?.sessions;
      if (intent === 'review' && record?.status === 'gap_found') return 0;
      if (intent === 'review') return prior ? 2 : 1;
      if (intent === 'expand') {
        const optional = planned?.core === false ? 1 : 0;
        if (!record?.sessions) return optional;
        if (item.unaskedCriterion) return 2 + optional;
        return 4 + optional;
      }
      if (planned?.core === false) return 5;
      if (!used && !prior) return 0;
      if (!used && record?.status === 'gap_found') return 1;
      if (record?.sessions) return used ? 8 : 7;
      return used ? 4 : 2;
    }
    ranked.sort((a, b) => {
      const dutyCoverage =
        (dutyCount.get(a.planned?.duty ?? '') ?? 0) - (dutyCount.get(b.planned?.duty ?? '') ?? 0);
      const dutyFrequency = dutyHistory.size
        ? (dutyHistory.get(a.planned?.duty ?? '') ?? a.record?.sessions ?? 0) -
          (dutyHistory.get(b.planned?.duty ?? '') ?? b.record?.sessions ?? 0)
        : 0;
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
        (typed && intent !== 'review'
          ? rank(a) < 0 || rank(b) < 0
            ? rank(a) - rank(b)
            : Number(a.planned?.core === false) - Number(b.planned?.core === false) ||
              Number(!!a.record?.sessions) - Number(!!b.record?.sessions) ||
              preference(a) - preference(b)
          : 0) ||
        rank(a) - rank(b) ||
        dutyCoverage ||
        dutyFrequency ||
        (session &&
        (session.round === 'hr' ||
          session.round === 'manager' ||
          session.round === 'project_deep_dive' ||
          !plan.length)
          ? Number(!!b.planned?.resumeLinked) - Number(!!a.planned?.resumeLinked)
          : 0) ||
        b.requirementPriority - a.requirementPriority ||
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
    if (pick.planned?.jobSpan) usedSpans.push(pick.planned.jobSpan);
    const duty = pick.planned?.duty;
    if (duty) dutyCount.set(duty, (dutyCount.get(duty) ?? 0) + 1);
    const topic = practiceTopic(
      {
        ...((professional || !session) && pick.planned),
        ...pick.skill,
        title: pick.planned?.skillTitle ?? pick.skill.title,
        routeExercise: pick.planned?.routeExercise,
      },
      pick.record,
      pick.planned?.personal,
    );
    if (session && topic.practice) {
      if (pick.record?.sessions) topic.practice.criterionRotation = pick.record.sessions;
      if (intent === 'expand' && !pick.planned?.personal) {
        if (pick.unaskedCriterion) topic.practice.criterionId = pick.unaskedCriterion;
        if (pick.record?.questions.length) {
          topic.practice.newScenario = true;
          topic.practice.approach = 'different_judgment';
        }
      }

      // Near-neighbour duties can share a case even when their rubric IDs differ.
      const earlier = pool
        .filter((c) => (duty && c.planned?.duty === duty) || c.area === pick.area)
        .sort(
          (a, b) =>
            Number(b.planned?.duty === duty) - Number(a.planned?.duty === duty) ||
            (b.record?.latest ?? 0) - (a.record?.latest ?? 0),
        )
        .flatMap((c) => c.record?.questions ?? []);
      topic.practice.recentQuestions = [
        ...new Set([...topic.practice.recentQuestions, ...earlier]),
      ].slice(0, 5);
    }
    const angleOffset = topic.practice?.newScenario ? (pick.record?.sessions ?? 0) : 0;
    plan.push(session ? withPerspective(topic, session, plan.length + angleOffset) : topic);
    plannedAreas.push(pick.area);
  }
  if (session && session.round !== 'hr' && (session.minutes ?? 0) >= 30)
    return groupAdjacentTopics(plan, plannedAreas);
  return plan;
}

// Keep the opener and the exact topic sets at the first three, first six, and later
// checkpoints. Reordering inside a block leaves room to carry a related case forward.
function groupAdjacentTopics(plan: InterviewTopic[], areas: string[]) {
  const order = plan.map((_, index) => index);
  function switches(indices: number[]) {
    return indices.slice(1).filter((index, i) => areas[index] !== areas[indices[i]!]).length;
  }
  for (let start = 0; start < order.length; start += 3) {
    let best = order.slice();
    const from = start || 1;
    const end = Math.min(start + 3, order.length);
    const permute = (indices: number[], position: number) => {
      if (position >= end) {
        if (switches(indices) < switches(best)) best = indices;
        return;
      }
      for (let next = position; next < end; next++) {
        const changed = indices.slice();
        [changed[position], changed[next]] = [indices[next]!, indices[position]!];
        permute(changed, position + 1);
      }
    };
    permute(order, from);
    order.splice(start, end - start, ...best.slice(start, end));
  }
  return order.map((index) => plan[index]!);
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
