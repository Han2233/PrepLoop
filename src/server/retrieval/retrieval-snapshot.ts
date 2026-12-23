import { z } from 'zod';
import { roleIdSchema } from '../../lib/role-id';
import { cardIdSchema, cardMetadataSchema } from '../content/knowledge-card';

const text = z.string().trim().min(1);
const skillIds = z.array(text);
const limit = z.int().nonnegative();
export const retrievalDefaults = { method: 'bm25-v1', k1: 1.2, b: 0.75, limit: 5 } as const;
export const retrievalQuerySchema = z.strictObject({
  query: z.string().trim(),
  skillIds: skillIds.default([]),
  limit: limit.default(retrievalDefaults.limit),
});
export type RetrievalQuery = z.input<typeof retrievalQuerySchema>;

const hitSchema = cardMetadataSchema
  .pick({ title: true, sourceTitle: true, sourceUrl: true, sourceVersion: true, retrievedAt: true })
  .partial({ retrievedAt: true })
  .extend({
    cardId: cardIdSchema,
    cardVersion: text,
    passageId: z.string().regex(/^card\.[^#]+#p[1-9]\d*$/),
    text: z.string().min(1),
    score: z.number().positive(),
    pinned: z.literal(true).optional(),
  })
  .refine((hit) => hit.passageId.startsWith(hit.cardId + '#p'), {
    path: ['passageId'],
    message: '段落编号与卡片 ID 不一致',
  })
  .refine((hit) => hit.pinned || hit.retrievedAt !== undefined, {
    path: ['retrievedAt'],
    message: '普通检索段落须保留原资料的查阅日期',
  });
export type RetrievalHit = z.output<typeof hitSchema>;

const snapshot = z.strictObject({
  method: z.literal(retrievalDefaults.method),
  roleId: roleIdSchema,
  query: z.string(),
  skillIds,
  limit,
  hits: z.array(hitSchema),
});

function validateHits(hits: RetrievalHit[], limit: number, roles: string[], ctx: z.RefinementCtx) {
  if (hits.length > limit)
    ctx.addIssue({ code: 'custom', path: ['hits'], message: '段落数超过检索上限' });
  const seen = new Set<string>();
  for (const [index, hit] of hits.entries()) {
    if (!roles.includes(hit.cardId.split('.')[1]!) || seen.has(hit.passageId))
      ctx.addIssue({
        code: 'custom',
        path: ['hits', index, 'passageId'],
        message: '检索段落重复或超出资料库范围',
      });
    seen.add(hit.passageId);
  }
}

export const retrievalSnapshotSchema = snapshot.superRefine((s, ctx) =>
  validateHits(s.hits, s.limit, [s.roleId], ctx),
);
export type RetrievalSnapshot = z.output<typeof retrievalSnapshotSchema>;

export const publicLessonSourcesSchema = snapshot
  .extend({
    method: z.literal('lesson-bm25-v2'),
    sourceRoleIds: z.array(roleIdSchema).refine((ids) => new Set(ids).size === ids.length),
  })
  .superRefine((s, ctx) => validateHits(s.hits, s.limit, s.sourceRoleIds, ctx));
export type PublicLessonSources = z.output<typeof publicLessonSourcesSchema>;
export const lessonRetrievalSnapshotSchema = z.union([
  retrievalSnapshotSchema,
  publicLessonSourcesSchema,
]);
export type LessonRetrievalSnapshot = z.output<typeof lessonRetrievalSnapshotSchema>;
