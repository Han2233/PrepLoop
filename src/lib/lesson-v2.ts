import { z } from 'zod';

export const interviewTrapSchema = z.object({
  trapQuestion: z.string().min(1),
  weakAnswer: z.string().min(1),
  strongAnswer: z.string().min(1),
  why: z.string().min(1),
});
export type InterviewTrap = z.infer<typeof interviewTrapSchema>;

export const speakBackDrillSchema = z.object({
  prompt: z.string().min(1),
  keySignals: z.array(z.string().min(1)).min(2).max(6),
  sampleStrongAnswer: z.string().min(1),
});
export type SpeakBackDrill = z.infer<typeof speakBackDrillSchema>;

export const lessonV2MetaSchema = z.object({
  version: z.literal(2),
  format: z.enum(['interactive', 'drill_card']),
  pitch60s: z.string().min(1),
  interviewTraps: z.array(interviewTrapSchema).min(1).max(4),
  speakBackDrill: speakBackDrillSchema,
});
export type LessonV2Meta = z.infer<typeof lessonV2MetaSchema>;

export const speakBackGradeSchema = z.object({
  hitSignals: z.array(z.string()),
  missedSignals: z.array(z.string()),
  polishTip: z.string().min(1),
});
export type SpeakBackGrade = z.infer<typeof speakBackGradeSchema>;
