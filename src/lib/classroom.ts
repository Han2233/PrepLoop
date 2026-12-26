import { z } from 'zod';
import { lessonResponse, lessonStepTarget } from './lesson';

export const courseTarget = lessonStepTarget.omit({ stepId: true });
export type CourseTarget = z.infer<typeof courseTarget>;
export const chatQuestion = z.strictObject({
  turnId: z.uuid(),
  stepId: lessonStepTarget.shape.stepId,
  question: z.string().trim().min(1).max(1600),
  intent: z.literal('hint').optional(),
  /** What the step's interactive widget shows right now, as the widget itself reports it (O1-25). */
  widgetState: z.string().trim().min(1).max(300).optional(),
});
export type ChatQuestion = z.infer<typeof chatQuestion>;
export const practiceSubmission = z.strictObject({
  attemptId: z.uuid(),
  itemIndex: z.int().min(0).max(3),
  previousAttemptId: z.uuid().optional(),
  response: lessonResponse,
});
export type PracticeSubmission = z.infer<typeof practiceSubmission>;

export const chatReply = z.string().trim().min(1).max(10000);
export const chatEvent = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('delta'), text: z.string() }),
  z.strictObject({
    kind: z.literal('saved'),
    text: chatReply,
    citedPassageIds: z.array(z.string()),
  }),
]);
export type ChatEvent = z.infer<typeof chatEvent>;
export type ClassroomMessage = {
  turnId: string;
  role: 'user' | 'assistant';
  stepId: string;
  content: string;
  citedPassageIds: string[];
};
export type PracticeAttempt = {
  attemptId: string;
  itemIndex: number;
  response: string;
  isCorrect: boolean | null;
  retrySuggested?: boolean;
  previousAttemptId?: string | null;
  feedback: string;
};

// Older attempts already showed the solution. New first attempts can invite a retry instead.
export function canShowSolution(attempts: readonly PracticeAttempt[]) {
  return attempts.some((attempt) => !attempt.retrySuggested);
}

// The lesson body can also use adjacent references such as 资料[1][2].
export function classroomCitationNumbers(text: string) {
  const pattern =
    /【资料\s*([^】]*)】|\[资料\s*([^\]]*)\]|资料\s*((?:\[\s*\d+\s*\])+)|资料\s*(\d+)/gu;
  return Array.from(text.matchAll(pattern)).flatMap((match) =>
    match[3]
      ? Array.from(match[3].matchAll(/\d+/g), (value) => value[0])
      : [(match[1] ?? match[2] ?? match[4] ?? '').trim()],
  );
}

// Slots outside a published lesson's 0..3 range are assigned only on the server.
export const recallIndex = -1;
export const variantIndex = -2;
export const linkedPracticeTarget = courseTarget.extend({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export type LinkedPracticeTarget = z.infer<typeof linkedPracticeTarget>;
export const linkedQuestion = z.enum(['recall', 'variant']);
export type LinkedQuestion = z.infer<typeof linkedQuestion>;
