import { canAskHandoff, inferFormat, incidentalDuty, inScope } from '../domain/interview-depth';
import type { RoleConfig } from '../content/role-config';
import { plannerPrompt } from '../agents/planner/prompts';
import {
  activeInterviewMaterialItems,
  recentMockInterviews,
  practicedRouteSkills,
  routeAnswerIds,
} from '../db/repositories/interview-practice';
import { readPrepChecklist } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import { readSkillObservations } from '../db/repositories/skill-observations';
import {
  practiceTopic,
  hasNewLesson,
  recommendPracticeTopic,
  type InterviewPracticeRecord,
  type RouteItem,
} from '../domain/interview-plan';
import { skillStateBasis } from '../domain/skill-status';
import type { InterviewCall } from '../domain/interview-state';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import {
  personalTopicArea,
  projectCurriculum,
  projectRoute,
  roleForProject,
  snapshotSchema,
} from './project-role';

type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;

/** Scope newly planned exercises to the route while retaining the original role version. */
export function interviewRouteRole(
  project: Project,
  role: RoleConfig,
  selected: Project['materialTopics'] = [],
): RoleConfig {
  const route = projectRoute({ ...project, materialTopics: selected });
  if (!route) return role;
  const eligible = new Set(
    role.skills.flatMap((area) =>
      area.topics.filter((topic) => !topic.deprecated).map((topic) => topic.skillId),
    ),
  );
  return {
    ...role,
    skills: route
      .map((area, index) => ({
        areaId: area.skills[0]?.skillId.includes('.personal.')
          ? 'personal'
          : 'practice' + (index + 1),
        title: area.title,
        topics: area.skills.filter((skill) => eligible.has(skill.skillId)),
      }))
      .filter((area) => area.topics.length),
  };
}

export async function interviewPool(ctx: ServiceContext, project: Project) {
  const active = new Map(
    (
      await activeInterviewMaterialItems(
        ctx,
        project.id,
        project.materialTopics.map((t) => t.itemId),
      )
    ).map((item) => [item.itemId, item]),
  );
  const selected = project.materialTopics.flatMap((hint) => {
    const item = active.get(hint.itemId);
    return item ? [{ ...hint, focus: item.focus }] : [];
  });
  const role = interviewRouteRole(project, await roleForProject(project, selected), selected);
  const skills = role.skills.flatMap((area) => area.topics.filter((topic) => !topic.deprecated));
  return { role, selected, skills, eligibleCount: new Set(skills.map((s) => s.skillId)).size };
}

export async function prepareInterviewPractice(ctx: ServiceContext, project: Project, hr = false) {
  const { role, selected, skills, eligibleCount } = await interviewPool(ctx, project);
  const basis =
    project.currentResumeId && project.currentJdId
      ? {
          projectId: project.id,
          resumeId: project.currentResumeId,
          jdId: project.currentJdId,
          roleConfigVersion: role.version,
          promptVersion: plannerPrompt.version,
        }
      : null;

  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const catalogIds = new Set(
    snapshot?.plan.areas.flatMap((area) =>
      area.topics.flatMap((topic) => (topic.catalogSkill ? [topic.catalogSkill] : [])),
    ),
  );
  const [history, observations, list, currentEvidence] = await Promise.all([
    recentMockInterviews(ctx, project.id),
    readSkillObservations(
      ctx,
      project.id,
      skills.map((skill) => skill.skillId),
    ),
    basis ? readPrepChecklist(ctx, project.id, { current: basis }) : null,
    !hr && catalogIds.size ? routeAnswerIds(ctx, project.id, role.version) : new Set<string>(),
  ]);
  const record = new Map<string, InterviewPracticeRecord>();
  const asked = new Map<string, Set<string>>();
  for (const { state, endedAt } of history) {
    if ((state.session?.round === 'hr') !== hr) continue;
    const counted = new Set<string>();
    for (const turn of state.turns) {
      if (turn.followUpIndex !== 0 || turn.recovery) continue;
      const topic = state.plan[turn.mainIndex];
      if (!topic) continue;
      const skillIds = topic.contextSkillId
        ? [topic.contextSkillId]
        : topic.practice?.personalSkillId
          ? [topic.practice.personalSkillId]
          : topic.skillIds;
      for (const skillId of skillIds) {
        if (state.roleVersion !== role.version && catalogIds.has(skillId)) continue;
        const criteria = asked.get(skillId) ?? new Set<string>();
        for (const id of turn.reviewScope ?? turn.targetCriterionIds) criteria.add(id);
        asked.set(skillId, criteria);
        if (counted.has(skillId) || !turn.answer || turn.hintLevel) continue;
        counted.add(skillId);
        const previous = record.get(skillId);
        record.set(skillId, {
          sessions: (previous?.sessions ?? 0) + 1,
          latest: previous?.latest ?? endedAt?.getTime() ?? 0,
          questions: [...new Set([...(previous?.questions ?? []), turn.question])].slice(0, 5),
          status: 'unverified',
        });
      }
    }
  }
  if (!hr && snapshot?.sections?.growth && history.length === 24) {
    for (const id of await practicedRouteSkills(ctx, project.id, role.version)) {
      if (!record.has(id))
        record.set(id, { sessions: 1, latest: 0, questions: [], status: 'unverified' });
    }
  }
  for (const [skillId, criteria] of asked) {
    if (!criteria.size) continue;
    const previous = record.get(skillId) ?? {
      sessions: 0,
      latest: 0,
      questions: [],
      status: 'unverified' as const,
    };
    record.set(skillId, { ...previous, askedCriterionIds: [...criteria] });
  }
  for (const skill of hr ? [] : skills) {
    const evidence = observations.filter(
      (entry) =>
        skill.skillId === entry.skillId &&
        (!catalogIds.has(skill.skillId) ||
          !entry.answerEvidence ||
          currentEvidence.has(entry.answerEvidence.utteranceId)),
    );
    if (!evidence.length) continue;
    const { progress, basis: source } = skillStateBasis(evidence);
    const lesson = evidence.findLast(
      (entry) => entry.kind === 'lesson_completed' && entry.sourceType === 'lesson',
    );
    record.set(skill.skillId, {
      ...(record.get(skill.skillId) ?? { sessions: 0, latest: 0, questions: [] }),
      status: progress.status,
      issueType: source?.issueType,
      gapAt: progress.status === 'gap_found' ? source?.createdAt.getTime() : undefined,
      recentLessonAt: lesson?.createdAt.getTime(),
    });
  }

  const areas = snapshot
    ? projectCurriculum(snapshot.plan, snapshot.bank, project.id, selected).areas
    : selected.length
      ? [personalTopicArea(role.roleId, selected)]
      : [];
  const routeAreas = new Map(
    areas.flatMap((area) => area.topics.map((topic) => [topic.skillId, area.areaId] as const)),
  );
  const readyQuestions = new Map<string, { question: string; call: InterviewCall }>();
  for (const area of areas) {
    for (const topic of area.topics) {
      if ('readyCall' in topic && topic.readyCall)
        readyQuestions.set(topic.skillId, { question: topic.exercise, call: topic.readyCall });
    }
  }
  const sections = snapshot?.sections?.items ?? [];
  const core = new Set(
    sections.filter((item) => item.priority === 'core').flatMap((item) => item.duties),
  );
  const linked = new Set(
    sections.filter((item) => item.resumeQuote).flatMap((item) => item.duties),
  );
  const route = areas.flatMap((area) =>
    area.topics.map((topic, index) => ({
      ...('duty' in topic &&
        topic.duty &&
        sections.length && { core: core.has(topic.duty), resumeLinked: linked.has(topic.duty) }),
      skillId: topic.skillId,
      skillTitle: topic.title,
      ...(area.areaId === 'personal'
        ? { personal: true }
        : {
            routeExercise: topic.exercise,
            duty: 'duty' in topic ? topic.duty : undefined,
            format: ('format' in topic && topic.format) || inferFormat(topic.exercise),
            ...('format' in topic && topic.format === 'task' && { taskBrief: topic.exercise }),
            publicCard: 'publicCard' in topic ? topic.publicCard : undefined,
            allowHandoff: canAskHandoff(role.name, ('duty' in topic && topic.duty) || ''),
            incidental:
              incidentalDuty(role.name, ('duty' in topic && topic.duty) || '') ||
              !inScope(role.name, ('duty' in topic && topic.duty) || '', topic.exercise),
          }),
      priority: index === 0 ? ('high' as const) : ('medium' as const),
    })),
  );
  const current =
    basis &&
    list?.resumeId === basis.resumeId &&
    list.jdId === basis.jdId &&
    list.roleConfigVersion === basis.roleConfigVersion &&
    list.promptVersion === basis.promptVersion
      ? list.items
      : [];
  // Matching a catalog entry supplies references, not a replacement for the learner's task.
  const checklist: RouteItem[] = [
    ...route.map((item) => {
      const prepared = current.find((c) => c.skillId === item.skillId);
      const source = prepared?.evidence.find((span) => span.source === 'job_description');
      return {
        ...item,
        priority: prepared?.priority ?? item.priority,
        resumeLinked:
          item.resumeLinked || prepared?.evidence.some((span) => span.source === 'resume'),
        jobSpan: source && { charStart: source.charStart, charEnd: source.charEnd },
      };
    }),
    ...(!snapshot
      ? current.filter((item) => !route.some(({ skillId }) => skillId === item.skillId))
      : []),
  ];
  return {
    role,
    skills,
    checklist,
    record,
    readyQuestions,
    routeAreas,
    eligibleCount,
  };
}

export function chooseInterviewPracticeTopic(
  selection: Awaited<ReturnType<typeof prepareInterviewPractice>>,
  skillId: string,
) {
  const skill = selection.skills.find((candidate) => candidate.skillId === skillId);
  if (!skill) throw new AppError('not_found');
  const target = selection.checklist.find((item) => item.skillId === skillId);
  return practiceTopic(
    {
      ...target,
      skillId,
      title: target?.skillTitle ?? skill.title,
      routeExercise: target?.routeExercise,
    },
    selection.record.get(skillId),
    target?.personal,
  );
}

export async function recommendInterviewPractice(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project || (project.intakeGoal !== null && !project.intakeSnapshot)) return null;
  const { role, checklist, record, routeAreas } = await prepareInterviewPractice(ctx, project);
  const next = recommendPracticeTopic(
    role,
    !project.intakeSnapshot ? checklist.filter((item) => !item.personal) : checklist,
    record,
    routeAreas,
  );
  if (!next) return null;
  const skillId = next.practice?.personalSkillId ?? next.skillIds[0];
  if (!skillId) return null;
  const progress = record.get(skillId);
  const reason =
    progress?.status === 'gap_found'
      ? '上次复盘发现这里还需要补充。试着说清楚你为什么这样判断。'
      : hasNewLesson(progress)
        ? '你已学过相关短课，用一道题试试怎么应用。'
        : !progress?.sessions
          ? '近期的模拟面试还没练到这项准备内容。'
          : '这次换个条件，看看你的结论会不会变。';
  return { skillId, title: next.focus, reason };
}
