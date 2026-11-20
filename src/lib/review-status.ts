import { z } from 'zod';

export const skillStatusSchema = z.enum(['unverified', 'gap_found', 'studied', 'reassessed']);
export type SkillStatus = z.infer<typeof skillStatusSchema>;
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
