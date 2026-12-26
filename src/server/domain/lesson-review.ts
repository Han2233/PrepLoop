import type { LessonDiagram, PracticeItem, ReviewNote } from '../../lib/lesson';
import { maxReviewNotes } from '../../lib/lesson';

interface CriterionCheck {
  task: string | null;
}
interface ReviewEdit {
  field?: string;
  quote: string;
  instruction: string;
}
interface ReviewedDraft {
  title: string;
  objectives: readonly string[];
  steps: readonly {
    title: string;
    body: string;
    narration: string;
    diagram?: LessonDiagram;
    check?: PracticeItem;
  }[];
  practice: readonly PracticeItem[];
}

/** Every route criterion was located in a default teaching step. */
export function criteriaCovered(audit: { checks: readonly CriterionCheck[] }) {
  return audit.checks.every((check) => check.task !== null);
}

/**
 * After the revision budget is spent, pick the most revised draft whose own audit located every
 * criterion and has no blocking findings. Returns -1 when no reviewed draft qualifies.
 */
export function publishableDraftIndex(
  audits: readonly (
    | {
        checks: readonly CriterionCheck[];
        moreIssues?: boolean;
        rechecks?: readonly { outcome: string }[];
        edits?: readonly { severity?: string }[];
      }
    | undefined
  )[],
) {
  return audits.findLastIndex(
    (audit) =>
      audit !== undefined &&
      !audit.moreIssues &&
      !audit.rechecks?.some((r) => r.outcome === 'open' || r.outcome === 'uncertain') &&
      criteriaCovered(audit) &&
      !audit.edits?.some((edit) => edit.severity !== 'polish'),
  );
}

function questionText(question: PracticeItem) {
  return [
    question.prompt,
    question.answer,
    question.explanation,
    ...(question.kind === 'single_choice' ? question.options : []),
  ];
}

function diagramText(diagram: LessonDiagram | undefined) {
  if (!diagram) return [];
  return [diagram.caption, diagram.kind === 'mermaid' ? diagram.code : JSON.stringify(diagram)];
}

/** Whether a reviewer's quote is a passage of the draft's own text, diagrams or questions. */
export function draftQuotes(draft: ReviewedDraft, quote: string) {
  return [
    draft.title,
    ...draft.objectives,
    ...draft.steps.flatMap((step) => [
      step.title,
      step.body,
      step.narration,
      ...diagramText(step.diagram),
      ...(step.check ? questionText(step.check) : []),
    ]),
    ...draft.practice.flatMap(questionText),
  ].some((text) => text.includes(quote));
}

/**
 * Attach the remaining audit comments to the step whose text they quote. A comment on an optional
 * question withholds that practice instead of publishing a disputed answer.
 */
export function locateReviewNotes(draft: ReviewedDraft, edits: readonly ReviewEdit[]) {
  const questions = [
    ...draft.steps.flatMap((step) => (step.check ? [step.check] : [])),
    ...draft.practice,
  ];
  const quotes = (texts: readonly string[], quote: string) =>
    texts.some((text) => text.includes(quote));
  let practiceDisputed = false;
  const notes: ReviewNote[] = [];
  for (const { quote, instruction, field } of edits) {
    // A scoped finding follows its verified anchor. Older ambiguous, unscoped
    // comments must still withhold a potentially disputed answer.
    const question = field?.match(/^question-(\d+)\./u);
    if (question) {
      practiceDisputed = true;
      continue;
    }
    const onQuestion = !field && questions.some((item) => quotes(questionText(item), quote));
    practiceDisputed ||= onQuestion;
    const index = draft.steps.findIndex(
      (step, i) =>
        (!field || field.startsWith('step-' + (i + 1) + '.')) &&
        quotes([step.title, step.body, step.narration, ...diagramText(step.diagram)], quote),
    );
    if (index >= 0) notes.push({ stepId: 'step-' + (index + 1), quote, instruction });
    else if (!onQuestion) notes.push({ quote, instruction });
  }
  return { notes: notes.slice(0, maxReviewNotes), practiceDisputed };
}
