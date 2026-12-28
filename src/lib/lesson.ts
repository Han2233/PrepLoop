import { z } from 'zod';
import {
  budgetSimDiagramSchema,
  capacityDiagramSchema,
  eventOrderDiagramSchema,
  interleavingDiagramSchema,
  pipelineProbeDiagramSchema,
} from './interactive-lesson';
import { flowDiagramSchema, parseLegacyMermaid, sequenceDiagramSchema } from './flow-diagram';
import { lessonWidgetSchema } from './lesson-widget';
import { lessonV2MetaSchema } from './lesson-v2';
import { exerciseFormat } from './exercise-format';

const text = z.string().trim().min(1);
const short = text.max(480);
const choice = z.strictObject({
  kind: z.literal('single_choice'),
  prompt: text.max(1200),
  options: z.array(short).min(2).max(5),
  answer: short,
  explanation: text.max(1400),
});
const written = z.strictObject({
  kind: z.literal('short_answer'),
  prompt: text.max(1200),
  answer: text.max(1400),
  explanation: text.max(1400),
});
export const practiceSchema = z
  .discriminatedUnion('kind', [choice, written])
  .refine(
    (q) =>
      q.kind === 'short_answer' ||
      (new Set(q.options).size === q.options.length && q.options.includes(q.answer)),
    'Use unique options and the exact correct option as the answer.',
  );
export type PracticeItem = z.infer<typeof practiceSchema>;
// Read-only: lessons generated before ADR-0027 are drawn by converting this source.
const mermaid = z.strictObject({
  kind: z.literal('mermaid'),
  code: text.max(2400),
  caption: short,
});

const chartLabel = text.max(50);
const chart = z
  .strictObject({
    kind: z.literal('chart'),
    chartType: z.enum(['line', 'bar']),
    xLabel: chartLabel,
    yLabel: chartLabel,
    unit: text.max(24),
    categories: z.array(chartLabel).min(2).max(10),
    series: z
      .array(
        z.strictObject({
          name: chartLabel,
          values: z.array(z.number().min(-1e12).max(1e12)).min(2).max(10),
        }),
      )
      .min(1)
      .max(4),
    caption: short,
  })
  .superRefine(({ categories, series }, ctx) => {
    if (
      new Set(categories).size !== categories.length ||
      new Set(series.map((s) => s.name)).size !== series.length
    )
      ctx.addIssue({ code: 'custom', message: 'Use distinct category and series names.' });
    if (series.some((s) => s.values.length !== categories.length))
      ctx.addIssue({
        code: 'custom',
        path: ['series'],
        message: 'Each series needs one value for every category in order.',
      });
  });

const itemId = z.string().regex(/^[a-z][a-z0-9_-]{0,20}$/i);
const variant = z.strictObject({
  title: chartLabel,
  layout: z.enum(['stack', 'sidebar']),
  order: z.array(itemId).min(2).max(5),
  emphasis: itemId,
  emphasisStyle: z.enum(['size', 'contrast', 'space']),
});
const layoutComparison = z
  .strictObject({
    kind: z.literal('layout_comparison'),
    items: z
      .array(z.strictObject({ id: itemId, text: text.max(100) }))
      .min(2)
      .max(5),
    variants: z.tuple([variant, variant]),
    caption: short,
  })
  .superRefine(({ items, variants }, ctx) => {
    const ids = new Set(items.map((item) => item.id));
    if (ids.size !== items.length || new Set(items.map((item) => item.text)).size !== items.length)
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Use distinct content items and identifiers.',
      });
    variants.forEach((v, i) => {
      if (
        v.order.length !== items.length ||
        new Set(v.order).size !== items.length ||
        v.order.some((id) => !ids.has(id)) ||
        !ids.has(v.emphasis)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i],
          message: 'Show every shared item once and emphasize one of them.',
        });
    });
    const [a, b] = variants;
    if (
      a.layout === b.layout &&
      a.emphasis === b.emphasis &&
      a.emphasisStyle === b.emphasisStyle &&
      a.order.every((id, i) => id === b.order[i])
    )
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: 'The visual treatments must visibly differ.',
      });
  });

const authoredKinds = [
  flowDiagramSchema,
  sequenceDiagramSchema,
  chart,
  layoutComparison,
  capacityDiagramSchema,
  eventOrderDiagramSchema,
  interleavingDiagramSchema,
  budgetSimDiagramSchema,
  pipelineProbeDiagramSchema,
] as const;
/** What new lessons may contain (ADR-0027 replaced Mermaid with flow and sequence diagrams). */
export const authoredDiagramSchema = z.discriminatedUnion('kind', [...authoredKinds]);
/** What stored lessons may contain: earlier lessons keep their Mermaid source. */
export const diagramSchema = z.discriminatedUnion('kind', [...authoredKinds, mermaid]);
export type LessonDiagram = z.infer<typeof diagramSchema>;
export type AuthoredDiagram = z.infer<typeof authoredDiagramSchema>;
/**
 * Per narration sentence, the flow node id or sequence message number it points at (O1-23).
 * A malformed pointer only loses its highlight: it never fails the lesson or triggers a retry.
 */
export const narrationFocusSchema = z
  .array(
    z
      .union([z.string().trim().max(24), z.int().min(1).max(99)])
      .nullable()
      .catch(null),
  )
  .max(12)
  .optional()
  .catch(undefined);
export type NarrationFocus = z.infer<typeof narrationFocusSchema>;
export const stepSchema = z.strictObject({
  title: text.max(100),
  body: text.max(2400),
  narration: text.max(1000),
  focus: narrationFocusSchema,
  diagram: diagramSchema.optional(),
  check: practiceSchema.optional(),
});
export const authoredStepSchema = stepSchema.extend({ diagram: authoredDiagramSchema.optional() });

/** Reads a stored diagram in the current format; earlier Mermaid sources are converted. */
export function currentDiagram(diagram: LessonDiagram): AuthoredDiagram | undefined {
  if (diagram.kind !== 'mermaid') return diagram;
  const parsed = parseLegacyMermaid(diagram.code);
  return parsed ? { ...parsed, caption: diagram.caption } : undefined;
}
import { materialHintSchema } from './personal-materials';

/** An audit comment left on a course whose route criteria were all located before publication. */
export const reviewNoteSchema = z.strictObject({
  stepId: text.max(160).optional(),
  quote: text.max(220),
  instruction: text.max(320),
});
export type ReviewNote = z.infer<typeof reviewNoteSchema>;
export const maxReviewNotes = 8;

export const lessonTeachingBasisSchema = z.strictObject({
  format: exerciseFormat.optional(),
  knowledge: text.optional(),
  pitfall: text.optional(),
  reference: z
    .strictObject({
      id: text,
      version: z.int().positive(),
      title: text,
      url: z.url({ protocol: /^https$/ }),
      sourceVersion: text,
    })
    .optional(),
});
export type LessonTeachingBasis = z.infer<typeof lessonTeachingBasisSchema>;

export const lessonSchema = z.strictObject({
  skillId: text,
  reviewNotes: z.array(reviewNoteSchema).min(1).max(maxReviewNotes).optional(),
  independentJudgment: short.optional(),
  personalReferences: z.array(materialHintSchema).max(2).optional(),
  selectedTopic: materialHintSchema.optional(),
  previousLesson: z.strictObject({ id: z.uuid(), title: text }).optional(),
  target: z.strictObject({ exercise: text, criteria: z.array(text).min(1) }).optional(),
  teachingBasis: lessonTeachingBasisSchema.optional(),
  title: text.max(100),
  objectives: z.array(short).min(1).max(4),
  steps: z
    .array(
      stepSchema.extend({
        id: text,
        sourcePassageIds: z.array(text),
        /** A checked, separately generated HTML widget (O1-25); drafts never carry one. */
        widget: lessonWidgetSchema.optional(),
      }),
    )
    .min(1)
    .max(6),
  practice: z.array(practiceSchema).max(4),
  sourcePassageIds: z.array(text),
  v2: lessonV2MetaSchema.optional(),
});
export type Lesson = z.infer<typeof lessonSchema>;
export const lessonSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('skill'), skillId: text.max(160) }),
  z.strictObject({ kind: z.literal('finding'), reviewId: z.uuid(), findingId: z.uuid() }),
]);
export type LessonSource = z.infer<typeof lessonSourceSchema>;
export function lessonPath(projectId: string, lessonId: string) {
  return '/projects/' + projectId + '/lessons/' + lessonId;
}

export const lessonStepTarget = z.strictObject({
  projectId: z.uuid(),
  lessonId: z.uuid(),
  stepId: z.string().min(1).max(160),
});
export type LessonStepTarget = z.infer<typeof lessonStepTarget>;
export const lessonResponse = z
  .string()
  .trim()
  .min(1, '请先作答。')
  .max(4000, '回答最多 4000 字。');
export type StepAnswerResult = { saved?: string; error?: string };
