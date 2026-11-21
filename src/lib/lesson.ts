import { z } from 'zod';

const text = z.string().trim().min(1);
const short = text.max(480);
const choice = z.strictObject({
  kind: z.literal('single_choice'),
  prompt: short,
  options: z.array(short).min(2).max(5),
  answer: short,
  explanation: text.max(1400),
});
const written = z.strictObject({
  kind: z.literal('short_answer'),
  prompt: short,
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
export const diagramSchema = z.strictObject({
  kind: z.literal('mermaid'),
  code: text.max(2400),
  caption: short,
});
export const stepSchema = z.strictObject({
  title: text.max(100),
  body: text.max(2400),
  narration: text.max(1000),
  diagram: diagramSchema.optional(),
  check: practiceSchema.optional(),
});
export const lessonSchema = z.strictObject({
  skillId: text,
  title: text.max(100),
  objectives: z.array(short).min(1).max(4),
  steps: z
    .array(stepSchema.extend({ id: text, sourcePassageIds: z.array(text) }))
    .min(2)
    .max(6),
  practice: z.array(practiceSchema).min(1).max(4),
  sourcePassageIds: z.array(text),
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
