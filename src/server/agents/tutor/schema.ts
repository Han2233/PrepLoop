import { z } from 'zod';
import { deliveryReviewSchema } from './delivery-review';
import { readingCheckSchema } from './reading-checks';
import { lessonSchema, stepSchema } from '../../../lib/lesson';
import type { JudgmentPlan } from './judgment';

export const draftSchema = lessonSchema
  .pick({ title: true, objectives: true, practice: true })
  .extend({
    steps: z
      .array(stepSchema.extend({ sourceNumbers: z.array(z.int().positive()).max(5) }))
      .min(2)
      .max(6),
  });
export type LessonDraft = z.infer<typeof draftSchema>;

export const openingNarrationMaxLength = 95;

export function tutorSchema(
  sourceCount: number,
  renderDiagram: (code: string) => string | null,
  experiment?: JudgmentPlan['visualExperiment'],
) {
  return draftSchema.superRefine((draft, ctx) => {
    if (experiment && !draft.steps.some((s) => s.diagram?.kind === experiment)) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'Include the interactive visual selected in the lesson plan.',
      });
    }
    if (draft.steps[0] && draft.steps[0].narration.length > openingNarrationMaxLength) {
      ctx.addIssue({
        code: 'too_big',
        origin: 'string',
        maximum: openingNarrationMaxLength,
        inclusive: true,
        path: ['steps', 0, 'narration'],
        message: 'Keep the opening narration focused on the immediate decision.',
      });
    }
    if (!draft.steps[0]?.diagram) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps', 0, 'diagram'],
        message: 'Open with an illustrated explanation.',
      });
    }
    if (draft.steps.filter((step) => step.check).length + draft.practice.length > 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Use at most one optional question across the entire lesson.',
      });
    }
    if (draft.steps.some((step) => step.sourceNumbers.some((n) => n > sourceCount))) {
      ctx.addIssue({ code: 'custom', message: 'Cite only supplied passages by number.' });
    }
    for (const [i, step] of draft.steps.entries()) {
      if (step.diagram?.kind === 'mermaid' && !renderDiagram(step.diagram.code))
        ctx.addIssue({
          code: 'custom',
          path: ['steps', i, 'diagram'],
          message: 'Invalid lesson diagram.',
        });
    }
  });
}

const auditCheck = z.strictObject({
  criterion: z.int().positive(),
  task: z.string().trim().min(1).max(40).nullable(),
  evidence: z.string().trim().min(1).max(140),
});

const timeReading = z.strictObject({
  field: z.string().trim().min(1).max(64),
  reading: z.string().trim().min(1).max(480),
});
const timePath = z.strictObject({
  coverage: z.enum(['explained', 'missing', 'irrelevant']),
  line: z.string().trim().min(1).max(80).nullable(),
});
const timeCheckSchema = z
  .strictObject({
    verdict: z.enum(['supported', 'revise']),
    observation: timeReading,
    later: timeReading,
    eventAfter: timePath,
    visibleAfter: timePath,
    decidingEvidence: timeReading,
  })
  .nullable();

const auditEdit = z.strictObject({
  quote: z.string().trim().min(1).max(220),
  instruction: z.string().trim().min(1).max(320),
});
export const lessonAuditSchema = z.strictObject({
  checks: z.array(auditCheck),
  reading: readingCheckSchema.optional(),
  timeCheck: timeCheckSchema.optional(),
  delivery: deliveryReviewSchema.optional(),
  reviews: z
    .array(
      z.strictObject({
        kind: z.enum(['statistics', 'population', 'progression']),
        field: z.string().trim().min(1).max(64),
        conclusion: z.enum(['supported', 'revise']),
        reason: z.string().trim().min(1).max(480),
      }),
    )
    .max(3)
    .optional(),
  edits: z.array(auditEdit).max(5),
});
export const currentLessonAuditSchema = lessonAuditSchema.extend({
  timeCheck: timeCheckSchema,
  delivery: deliveryReviewSchema,
  reading: readingCheckSchema,
  edits: z.array(auditEdit).max(3),
});
export type LessonAudit = z.infer<typeof lessonAuditSchema>;
