import { projectPlanVersion } from '../../lib/config-version';
import { materialHintSchema, type MaterialHint } from '../../lib/personal-materials';
import { z } from 'zod';
import { intakePlanSchema, type IntakePlan } from '../agents/planner/intake';
import { roleConfigSchema, type RoleConfig } from '../content/role-config';
import { loadRoleConfig } from '../content/load-role-config';
import { activeInterviewMaterialItems } from '../db/repositories/interview-practice';
import { readProject } from '../db/repositories/projects';
import { AppError } from '../errors';
import type { ServiceContext } from './context';

export function bankSnapshot(config: RoleConfig) {
  const { questionsVersion, questionTemplates, rubricVersion, criteria, ...role } = config;
  return {
    role,
    questions: { version: questionsVersion, questionTemplates },
    rubric: { rubricVersion, criteria },
  };
}
export const snapshotSchema = z.strictObject({
  plan: intakePlanSchema,
  bank: roleConfigSchema.nullable(),
  promptRef: z.string(),
  model: z.string(),
  matching: z.strictObject({ model: z.string(), promptRef: z.string() }).optional(),
});
export function personalTopicArea(roleId: string, selected: MaterialHint[]) {
  return {
    title: '我加入的考点',
    areaId: 'personal',
    topics: z
      .array(materialHintSchema)
      .parse(selected)
      .map((h) => ({
        skillId: roleId + '.personal.t' + h.itemId.replaceAll('-', ''),
        title: h.focus,
        exercise: h.focus,
        criteria: [
          '说明哪些信息在什么条件下会改变这个判断',
          '用这些信息解释能确定的结果。涉及几个步骤时，说清每个条件在哪一步起作用',
        ],
        catalogSkill: null,
      })),
  };
}

export function projectCurriculum(
  plan: IntakePlan,
  bank: RoleConfig | null,
  projectId: string,
  selected: MaterialHint[] = [],
) {
  const roleId = bank?.roleId ?? 'open';
  const version = projectPlanVersion(projectId);
  const areas = plan.areas.map((area, i) => ({
    title: area.title,
    areaId: 'practice' + (i + 1),
    topics: area.topics.map((t, j) => ({
      ...t,
      skillId: t.catalogSkill ?? roleId + '.practice' + (i + 1) + '.topic' + (j + 1),
    })),
  }));
  if (selected.length) areas.push(personalTopicArea(roleId, selected));
  const role: RoleConfig = {
    roleId,
    name: plan.roleName,
    version,
    rubricVersion: version,
    questionsVersion: bank?.questionsVersion ?? version,
    skills: [
      ...(bank?.skills ?? []),
      ...areas
        .map((a) => ({
          ...a,
          topics: a.topics
            .filter((t) => !t.catalogSkill)
            .map(({ skillId, title }) => ({ skillId, title })),
        }))
        .filter((a) => a.topics.length),
    ],
    criteria: [
      ...(bank?.criteria ?? []),
      ...areas.flatMap((a) =>
        a.topics.flatMap((t) =>
          t.criteria.map((description, i) => ({
            criterionId: t.skillId + (t.catalogSkill ? '.practice-check' : '.check') + (i + 1),
            skillId: t.skillId,
            description,
          })),
        ),
      ),
    ],
    questionTemplates: bank?.questionTemplates ?? [],
    sources: bank?.sources,
    followUpPolicy: bank?.followUpPolicy ?? {
      maxFollowUps: 2,
      rules: [
        {
          when: '回答缺少关键依据或适用条件',
          ask: '围绕刚才的回答改变一个条件，请候选人解释如何判断。',
        },
      ],
    },
    lessonRequirements: bank?.lessonRequirements ?? [
      '用具体岗位场景演示一个判断，再改变一个条件让学习者自己验证。',
    ],
  };
  return { role, areas };
}
type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;
// Preserve historical links when a material is disabled, reclassified or moved.
export async function inactivePersonalSkills(
  ctx: ServiceContext,
  project: Pick<Project, 'id' | 'roleId' | 'materialTopics'>,
) {
  const { id, roleId, materialTopics } = project;
  if (!materialTopics.length) return new Set<string>();
  const enabled = await activeInterviewMaterialItems(
    ctx,
    id,
    materialTopics.map((t) => t.itemId),
  );
  const active = new Set(enabled.map((t) => t.itemId));
  return new Set(
    personalTopicArea(
      roleId,
      materialTopics.filter((t) => !active.has(t.itemId)),
    ).topics.map((t) => t.skillId),
  );
}

export async function personalSkillUnavailable(
  ctx: ServiceContext,
  projectId: string,
  skillId: string,
) {
  if (!skillId.includes('.personal.')) return false;
  const project = await readProject(ctx, projectId);
  if (!project) return true;
  return (await inactivePersonalSkills(ctx, project)).has(skillId);
}

/**
 * The project's generated route as areas of skill ids in route order, including the topics the
 * learner added; null for projects planned before goal-first intake (O1-30).
 */
export function projectRoute(project: Pick<Project, 'id' | 'intakeSnapshot' | 'materialTopics'>) {
  if (!project.intakeSnapshot) return null;
  const { plan, bank } = snapshotSchema.parse(project.intakeSnapshot);
  return projectCurriculum(plan, bank, project.id, project.materialTopics).areas.map((a) => ({
    title: a.title,
    skills: a.topics.map((t) => ({ skillId: t.skillId, title: t.title })),
  }));
}
export async function roleForProject(
  project: Project,
  selected: MaterialHint[] = [],
): Promise<RoleConfig> {
  if (project.intakeSnapshot) {
    const { plan, bank } = snapshotSchema.parse(project.intakeSnapshot);
    return projectCurriculum(plan, bank, project.id, selected).role;
  }
  if (project.intakeGoal !== null) throw new AppError('role_unavailable');
  const role = await loadRoleConfig(project.roleId);
  if (!selected.length) return role;
  const area = personalTopicArea(role.roleId, selected);
  return {
    ...role,
    skills: [
      ...role.skills,
      { ...area, topics: area.topics.map(({ title, skillId }) => ({ title, skillId })) },
    ],
    criteria: [
      ...role.criteria,
      ...area.topics.flatMap((t) =>
        t.criteria.map((description, i) => ({
          skillId: t.skillId,
          criterionId: t.skillId + '.check' + (i + 1),
          description,
        })),
      ),
    ],
  };
}
export async function readProjectRole(ctx: ServiceContext, id: string) {
  const project = await readProject(ctx, id);
  if (!project) throw new AppError('project_not_found');
  return roleForProject(project);
}
