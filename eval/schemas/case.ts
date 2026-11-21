import { z } from 'zod';
import { issueTypeSchema } from '../../src/lib/review-status';
import { roleIdSchema } from '../../src/lib/role-id';

export const idSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, '需使用字母、数字、连字符或下划线');
export const label = z.string().trim().min(1);
// Keep the original UTF-16 offsets, including leading spaces in an answer.
const wording = z.string().refine((value) => value.trim().length > 0, '文字为空');
export const distinct = (values: readonly string[]) => new Set(values).size === values.length;
export const splitSchema = z.enum(['dev', 'test']);
export type Split = z.infer<typeof splitSchema>;
export const caseGroupSchema = z.strictObject({
  caseId: idSchema,
  roleId: roleIdSchema,
  questionFamily: label,
  projectScenario: label,
});
export type CaseGroup = z.infer<typeof caseGroupSchema>;
export const caseIndexSchema = z
  .array(caseGroupSchema)
  .min(1)
  .refine((rows) => distinct(rows.map((row) => row.caseId)), '案例 ID 重复');

const context = z
  .array(
    z.strictObject({
      utteranceId: idSchema,
      speakerRole: z.enum(['candidate', 'interviewer', 'unknown']),
      text: wording,
    }),
  )
  .refine(
    (rows) => distinct(['answer', ...rows.map((row) => row.utteranceId)]),
    '发言 ID 重复或占用保留 ID answer',
  );

export const evalCaseSchema = caseGroupSchema.extend({
  answerCategory: z
    .enum(['correct', 'partially_correct', 'factual_error', 'insufficient_context'])
    .optional(),
  input: z.strictObject({
    resume: wording,
    jobDescription: wording,
    question: wording,
    answer: wording,
    context,
  }),
});
export type EvalCase = z.infer<typeof evalCaseSchema>;

const evidenceSchema = z
  .strictObject({
    utteranceId: idSchema,
    charStart: z.int().nonnegative(),
    charEnd: z.int().positive(),
    quote: wording,
  })
  .refine(
    (span) => span.charEnd - span.charStart === span.quote.length,
    '字符区间须与原话长度一致',
  );

export const annotationSchema = z.strictObject({
  caseId: idSchema,
  annotatorId: idSchema.optional(),
  points: z
    .array(
      z.strictObject({
        pointId: idSchema,
        expectedPoint: wording,
        judgeable: z.boolean(),
        isProblem: z.boolean().optional(),
        criterionId: label.optional(),
        issueType: issueTypeSchema.optional(),
        evidence: z.array(evidenceSchema),
      }),
    )
    .refine((points) => distinct(points.map((point) => point.pointId)), '标注要点 ID 重复'),
});
export type Annotation = z.infer<typeof annotationSchema>;

export const hiddenFactSheetSchema = z.strictObject({
  scenarioId: idSchema,
  caseId: idSchema,
  unclearPoints: z.array(wording).min(1),
  facts: z
    .array(z.strictObject({ factId: idSchema, text: wording }))
    .min(1)
    .refine((facts) => distinct(facts.map((fact) => fact.factId)), '隐藏事实 ID 重复'),
});
export type HiddenFactSheet = z.infer<typeof hiddenFactSheetSchema>;

export const assignmentSchema = caseGroupSchema.extend({ split: splitSchema });
export type Assignment = z.infer<typeof assignmentSchema>;
export const splitPlanSchema = z.strictObject({
  seed: z.int().nonnegative(),
  devPerRole: z.int().nonnegative(),
  testPerRole: z.int().nonnegative(),
  assignments: z.array(assignmentSchema).min(1),
});
export type SplitPlan = z.infer<typeof splitPlanSchema>;
