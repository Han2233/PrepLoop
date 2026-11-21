import { z } from 'zod';
import { lessonResponse, lessonStepTarget } from './lesson';

export const courseTarget = lessonStepTarget.omit({ stepId: true });
export type CourseTarget = z.infer<typeof courseTarget>;
export const chatQuestion = z.strictObject({
  turnId: z.uuid(),
  stepId: lessonStepTarget.shape.stepId,
  question: z.string().trim().min(1).max(1600),
});
export type ChatQuestion = z.infer<typeof chatQuestion>;
export const practiceSubmission = z.strictObject({
  attemptId: z.uuid(),
  itemIndex: z.int().min(0).max(3),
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
  feedback: string;
};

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
