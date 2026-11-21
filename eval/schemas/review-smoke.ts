import { z } from 'zod';

const sampleSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  bank: z.enum(['backend', 'ai_app']).optional(),
  role: z.string().min(1),
  topic: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1),
  criterion: z.string(),
  prior: z.tuple([z.string(), z.string()]).nullable(),
});
export type ReviewSmokeSample = z.infer<typeof sampleSchema>;
export const reviewSmokeSamples = z
  .array(sampleSchema)
  .min(1)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, '重复的试用场景 ID')
  .refine(
    (rows) => rows.every((row) => row.bank || row.criterion.trim()),
    '开放岗位需要提供本题评价要点',
  );
