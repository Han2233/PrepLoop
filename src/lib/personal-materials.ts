import { z } from 'zod';

export const materialKinds = ['question', 'concept', 'recollection'] as const;
export const materialKindLabels = {
  question: '面试原题',
  concept: '资料知识点',
  recollection: '作者的回答或回忆',
};
export const materialKindSchema = z.enum(materialKinds);
export const focusSchema = z
  .string()
  .trim()
  .min(2)
  .max(220)
  .refine((s) => !s.includes('\0'));
export const materialHintSchema = z.strictObject({
  itemId: z.uuid(),
  materialId: z.uuid(),
  focus: focusSchema,
});
export type MaterialHint = z.infer<typeof materialHintSchema>;
export type MaterialFormState = { error?: string; saved?: boolean; id?: string };
