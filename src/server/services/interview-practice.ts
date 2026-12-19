import { plannerPrompt } from '../agents/planner/prompts';
import {
  activeInterviewMaterialItems,
  recentMockInterviews,
} from '../db/repositories/interview-practice';
import { readPrepChecklist } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import { readSkillObservations } from '../db/repositories/skill-observations';
import {
  practiceTopic,
  planInterviewTopics,
  type InterviewPracticeRecord,
  type RouteItem,
} from '../domain/interview-plan';
import { skillStateBasis } from '../domain/skill-status';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import {
  personalTopicArea,
  projectCurriculum,
  roleForProject,
  snapshotSchema,
} from './project-role';

type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;

export async function prepareInterviewPractice(ctx: ServiceContext, project: Project) {
  const role = await roleForProject(project);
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
  const skills = role.skills.flatMap((area) => area.topics.filter((topic) => !topic.deprecated));
  const [history, observations, list] = await Promise.all([
    recentMockInterviews(ctx, project.id),
    readSkillObservations(
      ctx,
      project.id,
      skills.map((skill) => skill.skillId),
    ),
    basis ? readPrepChecklist(ctx, project.id, { current: basis }) : null,
  ]);
  const record = new Map<string, InterviewPracticeRecord>();
  for (const { state, endedAt } of history) {
    const counted = new Set<string>();
    for (const turn of state.turns) {
      if (!turn.answer || turn.hintLevel || turn.followUpIndex !== 0) continue;
      const topic = state.plan[turn.mainIndex];
      if (!topic) continue;
      const skillIds = topic.practice?.personalSkillId
        ? [topic.practice.personalSkillId]
        : topic.skillIds;
      for (const skillId of skillIds) {
        if (counted.has(skillId)) continue;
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
  for (const skill of skills) {
    const evidence = observations.filter((entry) => skill.skillId === entry.skillId);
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

  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const areas = snapshot ? projectCurriculum(snapshot.plan, snapshot.bank, project.id).areas : [];
  const routeAreas = new Map(
    areas.flatMap((area) => area.topics.map((topic) => [topic.skillId, area.areaId] as const)),
  );
  const route = areas.flatMap((area) =>
    area.topics.map((topic, index) => ({
      skillId: topic.skillId,
      skillTitle: topic.title,
      routeExercise: topic.exercise,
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
    ...route.map((item) => ({
      ...item,
      priority: current.find((c) => c.skillId === item.skillId)?.priority ?? item.priority,
    })),
    ...current.filter((item) => !route.some(({ skillId }) => skillId === item.skillId)),
  ];
  return { role, skills, checklist, record, routeAreas };
}

export async function chooseInterviewPracticeTopic(
  ctx: ServiceContext,
  project: Project,
  selection: Awaited<ReturnType<typeof prepareInterviewPractice>>,
  skillId: string,
) {
  const skill = selection.skills.find((candidate) => candidate.skillId === skillId);
  if (skill) {
    const target = selection.checklist.find((item) => item.skillId === skillId);
    return practiceTopic(
      { skillId, title: target?.skillTitle ?? skill.title, routeExercise: target?.routeExercise },
      selection.record.get(skillId),
    );
  }

  const index = personalTopicArea(selection.role.roleId, project.materialTopics).topics.findIndex(
    (topic) => topic.skillId === skillId,
  );
  const hint = project.materialTopics[index];
  if (!hint) throw new AppError('not_found');
  const [active] = await activeInterviewMaterialItems(ctx, project.id, [hint.itemId]);
  if (!active) throw new AppError('not_found');
  return practiceTopic({ skillId, title: active.focus }, selection.record.get(skillId), true);
}

export async function recommendInterviewPractice(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project || (project.intakeGoal !== null && !project.intakeSnapshot)) return null;
  const { role, skills, checklist, record, routeAreas } = await prepareInterviewPractice(
    ctx,
    project,
  );
  const candidates = checklist.length
    ? checklist
    : skills.map(({ skillId, title }) => ({
        skillId,
        skillTitle: title,
        priority: 'high' as const,
      }));
  const pending = candidates.filter(({ skillId }) => {
    const progress = record.get(skillId);
    // Give new feedback a turn. A subsequent mock lets other topics rotate in
    // without resolving the original finding or replacing a same-question retake.
    return (progress?.gapAt ?? 0) > (progress?.latest ?? 0) || hasNewLesson(progress);
  });
  const [next] = planInterviewTopics(role, pending.length ? pending : checklist, 1, 0, {
    memory: record,
    routeAreas,
    routeOnly: true,
  });
  const skillId = next?.skillIds[0];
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

function hasNewLesson(progress?: InterviewPracticeRecord) {
  return (progress?.recentLessonAt ?? 0) > (progress?.latest ?? 0);
}
