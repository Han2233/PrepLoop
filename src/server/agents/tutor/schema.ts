import { z } from 'zod';
import { deliveryReviewSchema } from './delivery-review';
import { readingCheckSchema } from './reading-checks';
import { authoredStepSchema, lessonSchema, stepSchema } from '../../../lib/lesson';
import type { JudgmentPlan } from './judgment';

/** What the lesson author asks for on the step that needs a widget (O1-25). */
export const widgetPlanSchema = z.strictObject({
  type: z.enum(['simulation', 'walkthrough']),
  /** What the learner changes or steps through, and what they should see change. */
  goal: z.string().trim().min(1).max(240),
});
export type WidgetPlan = z.infer<typeof widgetPlanSchema>;

const draftOf = <S extends typeof stepSchema | typeof authoredStepSchema>(step: S) =>
  lessonSchema.pick({ title: true, objectives: true, practice: true }).extend({
    steps: z
      .array(
        step.extend({
          sourceNumbers: z.array(z.int().positive()).max(5),
          /** Asks for a separately generated HTML widget on this step (O1-25). */
          widgetPlan: widgetPlanSchema.optional(),
        }),
      )
      .min(2)
      .max(6),
  });
/** Saved drafts and checkpoints, including ones written with the former Mermaid diagrams. */
export const draftSchema = draftOf(stepSchema);
export type LessonDraft = z.infer<typeof draftSchema>;
/** What the tutor may write now: flow and sequence diagrams instead of Mermaid (ADR-0027). */
export const authoredDraftSchema = draftOf(authoredStepSchema);
export type AuthoredLessonDraft = z.infer<typeof authoredDraftSchema>;

export const openingNarrationMaxLength = 95;

const authoredSteps = authoredDraftSchema.shape.steps;
export const openingDraftSchema = authoredDraftSchema.extend({
  steps: z.tuple([authoredSteps.element]),
  practice: z.tuple([]),
});
const continuationDraftSchema = authoredDraftSchema.extend({
  steps: z.array(authoredSteps.element).min(1).max(5),
});

export function tutorSchema(
  sourceCount: number,
  experiment?: JudgmentPlan['visualExperiment'],
  segment?: { opening: AuthoredLessonDraft['steps'][number] } | 'opening',
) {
  const schema =
    segment === 'opening'
      ? openingDraftSchema
      : segment
        ? continuationDraftSchema
        : authoredDraftSchema;
  return schema.superRefine((part, ctx) => {
    const draft =
      segment && segment !== 'opening'
        ? { ...part, steps: [segment.opening, ...part.steps] }
        : part;
    if (segment === 'opening' && draft.steps[0]?.check) {
      ctx.addIssue({ code: 'custom', path: ['steps'], message: 'The opening has no question.' });
    }
    const planned = draft.steps.filter((s) => s.widgetPlan).length;
    if (
      experiment &&
      (experiment === 'widget'
        ? planned !== 1
        : !draft.steps.some((s) => s.diagram?.kind === experiment))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'Include the interactive visual selected in the lesson plan.',
      });
    }
    if (experiment !== 'widget' && planned > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'Plan a widget only when the lesson plan selects one.',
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
  criteria: z.array(z.int().positive()).max(32).optional(),
  impact: z.enum(['wrong', 'blocked', 'uncertain', 'style']).optional(),
  related: z
    .array(
      z
        .string()
        .trim()
        .max(70)
        .transform((id) => id.replace(/^@/u, '')),
    )
    .max(16)
    .optional(),
  verify: z.string().trim().min(1).max(240).optional(),
  field: z.string().trim().min(1).max(64).optional(),
  severity: z.enum(['critical', 'clarity', 'polish']).optional(),
  quote: z.string().trim().min(1).max(220),
  instruction: z.string().trim().min(1).max(320),
});
export const lessonAuditSchema = z.strictObject({
  moreIssues: z.boolean().optional(),
  rechecks: z
    .array(
      z.strictObject({
        prior: z.int().positive(),
        outcome: z.enum(['resolved', 'removed', 'open', 'uncertain']),
        line: z
          .string()
          .trim()
          .max(70)
          .transform((id) => id.replace(/^@/u, ''))
          .nullable(),
        reason: z.string().trim().min(1).max(240),
        edit: z.int().positive().nullable(),
      }),
    )
    .max(5)
    .optional(),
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
