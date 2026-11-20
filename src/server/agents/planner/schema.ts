import { z } from 'zod';
import { documentKindSchema, type DocumentKind } from '../../../lib/project-documents';
import { prepPrioritySchema } from '../../../lib/prep-checklist';

export interface PlannerMaterials {
  roleName: string;
  skills: { skillId: string; title: string; area: string }[];
  documents: Record<DocumentKind, string>;
}

const draftItem = z.strictObject({
  skillId: z.string().min(1),
  priority: prepPrioritySchema,
  reason: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .refine((value) => !value.includes('\0')),
  evidence: z
    .array(
      z.strictObject({
        source: documentKindSchema,
        quote: z.string().trim().min(1).max(240),
      }),
    )
    .min(1)
    .max(2),
});
const draftSchema = z.strictObject({ items: z.array(draftItem).max(8) });
export type PlannerDraft = z.infer<typeof draftSchema>;

export function plannerSchema({ skills, documents }: PlannerMaterials) {
  const allowed = new Set(skills.map((skill) => skill.skillId));
  return draftSchema.superRefine(({ items }, ctx) => {
    const seen = new Set<string>();
    for (const [i, item] of items.entries()) {
      if (!allowed.has(item.skillId) || seen.has(item.skillId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'skillId'],
          message: '技能不属于当前岗位，或已经列出。',
        });
      }
      seen.add(item.skillId);
      const sources = new Set<DocumentKind>();
      for (const [j, { source, quote }] of item.evidence.entries()) {
        if (sources.has(source) || !documents[source].includes(quote)) {
          ctx.addIssue({
            code: 'custom',
            path: ['items', i, 'evidence', j],
            message: '每份资料只引用一次，且引文必须逐字匹配该资料。',
          });
        }
        sources.add(source);
      }
    }
  });
}
