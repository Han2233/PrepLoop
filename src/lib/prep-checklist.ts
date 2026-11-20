import { z } from 'zod';
import { documentKindSchema } from './project-documents';

export const checklistIdSchema = z.uuid().toLowerCase();
export const prepPrioritySchema = z.enum(['high', 'medium', 'low']);
export const prepPriorityLabels = {
  high: '优先准备',
  medium: '随后准备',
  low: '有余力时准备',
} as const;
export const prepEvidenceSchema = z.strictObject({
  source: documentKindSchema,
  quote: z.string().trim().min(1).max(240),
  charStart: z.int().nonnegative(),
  charEnd: z.int().positive(),
});
export const prepItemSchema = z.strictObject({
  skillId: z.string().min(1),
  skillTitle: z.string().min(1),
  priority: prepPrioritySchema,
  reason: z.string().trim().min(1).max(400),
  evidence: z.array(prepEvidenceSchema).min(1).max(2),
  reference: z
    .strictObject({
      cardId: z.string(),
      cardVersion: z.string(),
      passageId: z.string(),
      title: z.string(),
      sourceTitle: z.string(),
      sourceUrl: z.url({ protocol: /^https?$/ }),
    })
    .nullable(),
});
export const prepItemsSchema = z.array(prepItemSchema).max(8);
export type PrepItem = z.infer<typeof prepItemSchema>;
