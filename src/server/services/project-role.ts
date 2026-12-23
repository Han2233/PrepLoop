import { internetRole } from '../domain/internet-role';
import { projectPlanVersion } from '../../lib/config-version';
import { materialHintSchema, type MaterialHint } from '../../lib/personal-materials';
import { z } from 'zod';
import { intakePlanSchema, type IntakePlan } from '../agents/planner/intake';
import { sectionSpecSchema } from '../agents/planner/sections';
import { roleConfigSchema, type RoleConfig } from '../content/role-config';
import { loadRoleConfig } from '../content/load-role-config';
import { activeInterviewMaterialItems } from '../db/repositories/interview-practice';
import { archivedProjectRoute, readProject } from '../db/repositories/projects';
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
const status = z.enum(['pending', 'running', 'ready', 'failed']);
export const sectionProgressSchema = z.strictObject({
  generationId: z.uuid(),
  includeGoal: z.boolean().optional(),
  changes: z
    .strictObject({
      added: z.array(z.string()),
      changed: z.array(z.string()),
      removed: z.array(z.string()),
    })
    .optional(),
  firstSkillId: z.string().optional(),
  resumeId: z.uuid().nullable().default(null),
  jdId: z.uuid().nullable().default(null),
  sequence: z.int().nonnegative().default(0),
  items: z
    .array(sectionSpecSchema.extend({ status, requested: z.boolean() }))
    .min(2)
    .max(8),
  audit: status,
  growthRequests: z
    .array(
      z.strictObject({
        amount: z.int().positive().max(12),
        area: z.int().min(0).max(7).optional(),
        target: z.int().min(1).max(12).optional(),
      }),
    )
    // Eight areas, whole project, manual refill and a longer follow-on session.
    .max(11)
    .optional(),
  growth: z
    .strictObject({
      batch: z.int().positive(),
      added: z.int().nonnegative().max(12),
    })
    .optional(),
  uncertain: z.array(z.string()),
});
export const snapshotSchema = z.strictObject({
  internetTarget: z.literal('v1').optional(),
  sections: sectionProgressSchema.optional(),
  plan: intakePlanSchema,
  bank: roleConfigSchema.nullable(),
  promptRef: z.string(),
  model: z.string(),
  matching: z.strictObject({ model: z.string(), promptRef: z.string() }).optional(),
});
export function isInternetSnapshot(snapshot: z.infer<typeof snapshotSchema>) {
  const signal = internetRole(snapshot.plan.roleName);
  if (signal === 'outside') return false;
  return (
    snapshot.internetTarget === 'v1' ||
    signal === 'internet' ||
    snapshot.plan.bank === 'backend' ||
    snapshot.plan.bank === 'ai_app'
  );
}

export function encodeSnapshot(snapshot: z.infer<typeof snapshotSchema>) {
  const raw = { ...snapshot, bank: snapshot.bank ? bankSnapshot(snapshot.bank) : null };
  snapshotSchema.parse(raw);
  return raw;
}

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
  const version = projectPlanVersion(plan.revisionId ?? projectId);
  const areas = plan.areas.map((area, i) => ({
    title: area.title,
    areaId: 'practice' + (i + 1),
    topics: area.topics.map(({ practiceId, ...t }, j) => ({
      ...t,
      skillId: t.catalogSkill ?? practiceId ?? roleId + '.practice' + (i + 1) + '.topic' + (j + 1),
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
            description:
              t.publicCard && !t.readyCall && i === 0
                ? description + '（核对时留意：' + t.publicCard.pitfall + '）'
                : description,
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

/** A live project can have pending work or reports tied to an earlier revision. */
export async function projectForVersion(ctx: ServiceContext, id: string, roleVersion?: string) {
  const project = await readProject(ctx, id);
  if (!project) throw new AppError('project_not_found');
  if (!roleVersion) return project;
  // For older goal-first projects the snapshot is authoritative, even when the
  // project row still lists the catalog's original configuration version.
  const currentVersion = project.intakeSnapshot
    ? projectPlanVersion(snapshotSchema.parse(project.intakeSnapshot).plan.revisionId ?? id)
    : project.roleConfigVersion;
  if (roleVersion === currentVersion) return project;
  const archived = await archivedProjectRoute(ctx, id, roleVersion);
  if (!archived) throw new AppError('not_found');
  const { plan, bank } = snapshotSchema.parse(archived.intakeSnapshot);
  if (projectPlanVersion(plan.revisionId ?? id) !== roleVersion) throw new AppError('not_found');
  return {
    ...project,
    ...archived,
    roleConfigVersion: roleVersion,
    roleId: bank?.roleId ?? 'open',
    roleLabel: plan.roleName,
  };
}

export async function readProjectRole(
  ctx: ServiceContext,
  id: string,
  roleVersion?: string,
  includePersonal = false,
) {
  const project = await projectForVersion(ctx, id, roleVersion);
  return roleForProject(project, includePersonal ? project.materialTopics : []);
}

// Reuse unchanged tasks once, regardless of their position. Never transfer a learning
// record just because two unrelated questions shared a column in successive plans.
export function reviseIntakePlan(
  plan: IntakePlan,
  previous: Project,
  revisionId: string,
): IntakePlan {
  const old = previous.intakeSnapshot ? snapshotSchema.parse(previous.intakeSnapshot) : null;
  const roleId = plan.bank ?? 'open';
  const candidates =
    old && old.plan.roleName === plan.roleName && previous.roleId === roleId
      ? projectCurriculum(old.plan, old.bank, previous.id).areas.flatMap((a) =>
          a.topics.filter((t) => !t.catalogSkill),
        )
      : [];
  let index = 0;
  return {
    ...plan,
    revisionId,
    // Keep the original offsets for confirming excerpts, never as new model input.
    resumeExcerpt: old?.plan.resumeExcerpt ?? null,
    jdExcerpt: old?.plan.jdExcerpt ?? null,
    areas: plan.areas.map((area) => ({
      ...area,
      topics: area.topics.map((topic) => {
        if (topic.catalogSkill) return topic;
        const match = candidates.findIndex(
          (t) =>
            t.title === topic.title &&
            t.exercise === topic.exercise &&
            JSON.stringify(t.criteria) === JSON.stringify(topic.criteria),
        );
        const practiceId =
          match < 0
            ? roleId + '.practice.r' + revisionId.replaceAll('-', '') + 't' + ++index
            : candidates.splice(match, 1)[0]!.skillId;
        return { ...topic, practiceId };
      }),
    })),
  };
}
