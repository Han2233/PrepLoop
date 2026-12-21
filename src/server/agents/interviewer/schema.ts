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
const comparable = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');

export function isConciseQuestion(value: string) {
  return Array.from(value).length <= 160 && (value.match(/[?？]+/gu)?.length ?? 0) <= 1;
}

// A route exercise is private to the interviewer. An explicit request to decide
// from a dataset needs the figures in the visible question too.
function missingFigures(exercise: string | undefined, question: string) {
  return (
    exercise &&
    (exercise.match(/[0-9０-９]+/gu)?.length ?? 0) >= 2 &&
    !/[0-9０-９]/u.test(question) &&
    /^(?:请)?(?:根据|依据|结合|基于|参照)[^，。？：]{0,20}(?:数据|数值|数字|报表|表格)[，。：]/u.test(
      question,
    )
  );
}
const conciseQuestionMessage =
  'Ask one question in at most 160 characters. Retain only the facts needed for the decision.';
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
  const current = comparable(questionText);
  return [
    ...materials.practice.recentQuestions,
    ...materials.history.map((turn) => turn.question),
  ].some((earlier) => comparable(earlier) === current);
}

export function mainQuestionSchema(materials: InterviewMaterials) {
  return main.superRefine((draft, ctx) => {
    if (materials.practice && !isConciseQuestion(draft.question))
      ctx.addIssue({ code: 'custom', path: ['question'], message: conciseQuestionMessage });
    if (missingFigures(materials.practice?.routeExercise, draft.question))
      ctx.addIssue({ code: 'custom', path: ['question'], message: 'Include the figures needed.' });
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
      if (!isConciseQuestion(draft.question))
        ctx.addIssue({ code: 'custom', path: ['question'], message: conciseQuestionMessage });
      if (!materials.history.at(-1)?.answer?.includes(draft.answerQuote))
        ctx.addIssue({
          code: 'custom',
          path: ['answerQuote'],
          message: 'Quote the latest candidate answer.',
        });
      const current = comparable(draft.question);
      if (materials.history.some((turn) => comparable(turn.question) === current))
        ctx.addIssue({ code: 'custom', path: ['question'], message: 'Follow-up already asked.' });
    }
  });
}
