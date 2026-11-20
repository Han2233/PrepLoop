import { z } from 'zod';
import { roleIdSchema } from '../../lib/role-id';

const text = z.string().trim().min(1);
const slug = '[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*';
const areaId = z.string().regex(new RegExp('^' + slug + '$'), '无效的领域 ID');
export const skillIdSchema = z
  .string()
  .regex(
    new RegExp('^' + [slug, slug, slug].join('\\.') + '$'),
    '技能 ID 应为 <roleId>.<area>.<topic>',
  );
const criterionId = z
  .string()
  .regex(
    new RegExp('^' + [slug, slug, slug, slug].join('\\.') + '$'),
    '评价要点 ID 应为 <skillId>.<point>',
  );
const questionTemplateId = z
  .string()
  .regex(new RegExp('^' + slug + '\\.q\\.' + slug + '$'), '问题模板 ID 应为 <roleId>.q.<slug>');
const deprecated = z.boolean().optional();
const sourceId = z.string().regex(new RegExp('^' + slug + '$'), '无效的来源 ID');
const sourceKind = z.enum([
  'company_assignment',
  'candidate_report',
  'community_guide',
  'job_description',
  'technical_reference',
]);
const source = z.strictObject({
  sourceId,
  kind: sourceKind,
  title: text,
  url: z.url({ protocol: /^https$/ }),
});

function registerId(
  seen: Set<string>,
  id: string,
  ctx: z.RefinementCtx,
  path: (string | number)[],
) {
  if (seen.has(id)) ctx.addIssue({ code: 'custom', path, message: '重复的 ID ' + id });
  seen.add(id);
}

function references(id: z.ZodString) {
  return z
    .array(id)
    .min(1)
    .superRefine((ids, ctx) => {
      const seen = new Set<string>();
      ids.forEach((value, index) => registerId(seen, value, ctx, [index]));
    });
}

function checkSourceRefs(
  ids: string[] | undefined,
  sources: ReadonlyMap<string, z.infer<typeof sourceKind>>,
  purpose: 'inspirationIds' | 'referenceIds',
  ctx: z.RefinementCtx,
  parent: (string | number)[],
) {
  const path = [...parent, purpose];
  if (!ids && sources.size > 0) {
    ctx.addIssue({ code: 'custom', path, message: '请列出这项内容的来源' });
  }
  ids?.forEach((id, index) => {
    const kind = sources.get(id);
    const appropriateKind =
      purpose === 'referenceIds' ? kind === 'technical_reference' : kind !== 'technical_reference';
    if (!kind || !appropriateKind) {
      const message = !kind ? '找不到来源 ' : '来源类别与用途不符 ';
      ctx.addIssue({ code: 'custom', path: [...path, index], message: message + id });
    }
  });
}

const roleDocument = z.strictObject({
  roleId: roleIdSchema,
  name: text,
  version: text,
  sources: z.array(source).min(1).optional(),
  skills: z
    .array(
      z.strictObject({
        areaId,
        title: text,
        topics: z.array(z.strictObject({ skillId: skillIdSchema, title: text, deprecated })).min(1),
      }),
    )
    .min(1),
  followUpPolicy: z.strictObject({
    maxFollowUps: z.int().nonnegative().default(2),
    rules: z.array(z.strictObject({ when: text, ask: text })),
  }),
  lessonRequirements: z.array(text).min(1),
});

const questionsDocument = z.strictObject({
  version: text,
  questionTemplates: z
    .array(
      z.strictObject({
        questionTemplateId,
        prompt: text,
        inspirationIds: references(sourceId).optional(),
        skillIds: references(skillIdSchema),
        criterionIds: references(criterionId),
        deprecated,
      }),
    )
    .min(1),
});

const rubricDocument = z.strictObject({
  rubricVersion: text,
  criteria: z
    .array(
      z.strictObject({
        criterionId,
        skillId: skillIdSchema,
        description: text,
        referenceIds: references(sourceId).optional(),
        deprecated,
      }),
    )
    .min(1),
});

/** Paths start with the source document so authors can locate a broken reference. */
export const roleConfigSchema = z
  .strictObject({ role: roleDocument, questions: questionsDocument, rubric: rubricDocument })
  .superRefine(({ role, questions, rubric }, ctx) => {
    const areas = new Set<string>();
    const skills = new Set<string>();
    const declaredIds = new Set<string>();
    const criterionSkills = new Map<string, string>();
    const sources = new Map<string, z.infer<typeof sourceKind>>();
    role.sources?.forEach((item, i) => {
      if (sources.has(item.sourceId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['role', 'sources', i, 'sourceId'],
          message: '重复的来源 ID ' + item.sourceId,
        });
      }
      sources.set(item.sourceId, item.kind);
    });

    role.skills.forEach((area, i) => {
      registerId(areas, area.areaId, ctx, ['role', 'skills', i, 'areaId']);
      area.topics.forEach((topic, j) => {
        const path = ['role', 'skills', i, 'topics', j, 'skillId'];
        registerId(declaredIds, topic.skillId, ctx, path);
        if (!topic.skillId.startsWith(role.roleId + '.' + area.areaId + '.'))
          ctx.addIssue({
            code: 'custom',
            path,
            message: '技能 ID 与岗位或所属领域不一致 ' + topic.skillId,
          });
        skills.add(topic.skillId);
      });
    });

    rubric.criteria.forEach((criterion, i) => {
      const path = ['rubric', 'criteria', i];
      checkSourceRefs(criterion.referenceIds, sources, 'referenceIds', ctx, path);
      registerId(declaredIds, criterion.criterionId, ctx, [...path, 'criterionId']);
      if (!skills.has(criterion.skillId))
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'skillId'],
          message: '找不到技能 ' + criterion.skillId,
        });
      if (!criterion.criterionId.startsWith(criterion.skillId + '.'))
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'criterionId'],
          message: '要点 ID 与所属技能不一致 ' + criterion.criterionId,
        });
      criterionSkills.set(criterion.criterionId, criterion.skillId);
    });

    questions.questionTemplates.forEach((question, i) => {
      const path = ['questions', 'questionTemplates', i];
      checkSourceRefs(question.inspirationIds, sources, 'inspirationIds', ctx, path);
      registerId(declaredIds, question.questionTemplateId, ctx, [...path, 'questionTemplateId']);
      if (!question.questionTemplateId.startsWith(role.roleId + '.q.'))
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'questionTemplateId'],
          message: '问题模板不属于当前岗位 ' + question.questionTemplateId,
        });
      question.skillIds.forEach((id, j) => {
        if (!skills.has(id))
          ctx.addIssue({
            code: 'custom',
            path: [...path, 'skillIds', j],
            message: '找不到技能 ' + id,
          });
      });
      question.criterionIds.forEach((id, j) => {
        const skill = criterionSkills.get(id);
        if (skill === undefined || !question.skillIds.includes(skill))
          ctx.addIssue({
            code: 'custom',
            path: [...path, 'criterionIds', j],
            message:
              skill === undefined ? '找不到评价要点 ' + id : '要点所属技能未列入本题 ' + skill,
          });
      });
    });
  })
  .transform(({ role, questions, rubric }) => ({
    ...role,
    questionsVersion: questions.version,
    questionTemplates: questions.questionTemplates,
    ...rubric,
  }));

export type RoleConfig = z.infer<typeof roleConfigSchema>;
export type FollowUpPolicy = RoleConfig['followUpPolicy'];
