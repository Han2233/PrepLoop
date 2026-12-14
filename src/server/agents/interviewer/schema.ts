import { z } from 'zod';
import type { DocumentKind } from '../../../lib/project-documents';

export interface InterviewMaterials {
  roleName: string;
  personalAngles?: string[];
  focus: string;
  practice?: {
    approach: 'baseline' | 'clarify_foundation' | 'explain' | 'apply' | 'different_judgment';
    recentQuestions: string[];
    routeExercise?: string;
    selectedPersonalTopic: boolean;
  };
  round: { number: number; total: number };
  documents: Record<DocumentKind, string>;
  history: { mainIndex: number; followUpIndex: number; question: string; answer: string | null }[];
  criteria: { criterionId: string; description: string }[];
  templates: { questionTemplateId: string; prompt: string }[];
  rules: { when: string; ask: string }[];
}

const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0'));
const question = text.max(600);
const quote = text.max(240);
const targetCriterionIds = z.array(z.string());
const basis = z.strictObject({ source: z.enum(['resume', 'answer']), quote });
const main = z.strictObject({
  question,
  basis: basis.nullable(),
  questionTemplateId: z.string().nullable(),
  targetCriterionIds,
});
export type MainQuestion = z.infer<typeof main>;

const decision = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('follow_up'),
    question,
    answerQuote: quote,
    targetCriterionIds,
    rationale: text.max(400),
  }),
  z.strictObject({
    decision: z.literal('next_question'),
    rationale: text.max(400),
    targetCriterionIds: z.array(z.string()).length(0),
  }),
]);
export type InterviewDecision = z.infer<typeof decision>;

function validCriteria(materials: InterviewMaterials, ids: string[]) {
  return (
    new Set(ids).size === ids.length &&
    ids.every((id) => materials.criteria.some((c) => c.criterionId === id))
  );
}

export function repeatedMainQuestion(materials: InterviewMaterials, questionText: string) {
  if (!materials.practice) return false;
  const comparable = (value: string) =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\s]/gu, '');
  const current = comparable(questionText);
  return [
    ...materials.practice.recentQuestions,
    ...materials.history.map((turn) => turn.question),
  ].some((earlier) => comparable(earlier) === current);
}

export function mainQuestionSchema(materials: InterviewMaterials) {
  return main.superRefine((draft, ctx) => {
    if (repeatedMainQuestion(materials, draft.question))
      ctx.addIssue({ code: 'custom', path: ['question'], message: 'Main question already asked.' });
    if (!validCriteria(materials, draft.targetCriterionIds))
      ctx.addIssue({
        code: 'custom',
        path: ['targetCriterionIds'],
        message: 'Unknown or repeated criterion.',
      });
    if (
      draft.questionTemplateId !== null &&
      !materials.templates.some(
        (t) => t.questionTemplateId === draft.questionTemplateId && t.prompt === draft.question,
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['questionTemplateId'],
        message: 'Template attribution requires the supplied original question.',
      });
    if (draft.basis) {
      const { source, quote } = draft.basis;
      const found =
        source === 'resume'
          ? materials.documents.resume.includes(quote)
          : materials.history.some((turn) => turn.answer?.includes(quote));
      if (!found)
        ctx.addIssue({
          code: 'custom',
          path: ['basis'],
          message: 'Personal evidence must match a candidate source.',
        });
    }
  });
}

export function followUpSchema(materials: InterviewMaterials) {
  return decision.superRefine((draft, ctx) => {
    if (!validCriteria(materials, draft.targetCriterionIds))
      ctx.addIssue({
        code: 'custom',
        path: ['targetCriterionIds'],
        message: 'Unknown or repeated criterion.',
      });
    if (draft.decision === 'follow_up') {
      if (!materials.history.at(-1)?.answer?.includes(draft.answerQuote))
        ctx.addIssue({
          code: 'custom',
          path: ['answerQuote'],
          message: 'Quote the latest candidate answer.',
        });
      if (materials.history.some((turn) => turn.question === draft.question))
        ctx.addIssue({ code: 'custom', path: ['question'], message: 'Follow-up already asked.' });
    }
  });
}
