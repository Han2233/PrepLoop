import { z } from 'zod';

export const skillStatusSchema = z.enum([
  'unverified',
  'demonstrated',
  'gap_found',
  'studied',
  'reassessed',
]);
export type SkillStatus = z.infer<typeof skillStatusSchema>;
export const skillObservationKindSchema = z.enum([
  'resume_claim',
  'jd_requirement',
  'answer_evidence',
  'finding',
  'lesson_completed',
  'retake_reviewed',
]);
export type SkillObservationKind = z.infer<typeof skillObservationKindSchema>;
export const issueTypeSchema = z.enum([
  'knowledge_gap',
  'unclear_expression',
  'missing_project_detail',
  'insufficient_context',
]);
export type IssueType = z.infer<typeof issueTypeSchema>;
export const verificationVerdictSchema = z.enum([
  'keep',
  'revise',
  'insufficient_evidence',
  'withdraw',
]);
export type VerificationVerdict = z.infer<typeof verificationVerdictSchema>;

export const answerEvidenceSchema = z
  .strictObject({
    revisionId: z.uuid(),
    utteranceId: z.uuid(),
    charStart: z.int().nonnegative(),
    charEnd: z.int().positive(),
    quote: z.string().refine((text) => text.trim().length > 0),
  })
  .refine(({ charEnd, charStart, quote }) => charEnd - charStart === quote.length);
export type AnswerEvidence = z.infer<typeof answerEvidenceSchema>;
export type SkillProgress =
  | { status: 'demonstrated'; answer: AnswerEvidence }
  | { status: Exclude<SkillStatus, 'demonstrated'>; answer?: never };
