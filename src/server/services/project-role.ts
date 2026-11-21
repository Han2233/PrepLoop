import { z } from 'zod';
import { intakePlanSchema, type IntakePlan } from '../agents/planner/intake';
import { roleConfigSchema, type RoleConfig } from '../content/role-config';
import { loadRoleConfig } from '../content/load-role-config';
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
});
export function projectCurriculum(plan: IntakePlan, bank: RoleConfig | null, projectId: string) {
  const roleId = bank?.roleId ?? 'open';
  const version = 'plan-' + projectId;
  const areas = plan.areas.map((area, i) => ({
    title: area.title,
    areaId: 'practice' + (i + 1),
    topics: area.topics.map((t, j) => ({
      ...t,
      skillId: t.catalogSkill ?? roleId + '.practice' + (i + 1) + '.topic' + (j + 1),
    })),
  }));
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
export function roleForProject(project: Project) {
  if (project.intakeSnapshot) {
    const { plan, bank } = snapshotSchema.parse(project.intakeSnapshot);
    return projectCurriculum(plan, bank, project.id).role;
  }
  if (project.intakeGoal !== null) throw new AppError('role_unavailable');
  return loadRoleConfig(project.roleId);
}
export async function readProjectRole(ctx: ServiceContext, id: string) {
  const project = await readProject(ctx, id);
  if (!project) throw new AppError('project_not_found');
  return roleForProject(project);
}
