import { z } from 'zod';
import { roleIdSchema } from '../../src/lib/role-id';
import { distinct, idSchema, label } from './case';

const commit = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/, '需要完整 Git 提交哈希');
const ids = z.array(idSchema).refine(distinct, '列表 ID 重复');
const utcTime = z.iso.datetime();
const condition = z.enum([
  'direct_llm',
  'review_pipeline',
  'direct_interviewer',
  'interview_pipeline',
]);
export type EvalCondition = z.infer<typeof condition>;

export const frozenConfigSchema = z.strictObject({
  experimentId: idSchema,
  gitCommit: commit,
  modelAlias: label,
  systemFingerprint: label,
  modelRelease: label,
  generationParams: z
    .record(
      label,
      z.strictObject({
        thinking: z.enum(['enabled', 'disabled']),
        reasoningEffort: label.optional(),
        maxTokens: z.int().positive(),
        responseFormat: z.enum(['json_object', 'text']),
      }),
    )
    .refine((entries) => Object.keys(entries).length > 0, '需要冻结生成参数'),
  promptRefs: z
    .array(z.string().regex(/^[^@\s]+@[^#\s]+#[0-9a-f]{8}$/, '无效的 PromptRef'))
    .min(1)
    .refine(distinct),
  roleVersions: z
    .record(roleIdSchema, z.strictObject({ roleConfigVersion: label, rubricVersion: label }))
    .refine((entries) => Object.keys(entries).length > 0, '需要冻结岗位版本'),
  knowledgeCardsHash: z.string().regex(/^[a-f0-9]{64}$/, '需要 SHA-256 哈希'),
  retrievalParams: z.strictObject({
    method: z.literal('bm25-v1'),
    k1: z.number().positive(),
    b: z.number().min(0).max(1),
    limit: z.int().nonnegative(),
  }),
  subsets: z.strictObject({
    followUpScenarioIds: ids,
    learningCaseIds: ids,
    secondReviewerCaseIds: ids,
  }),
});
export type FrozenConfig = z.infer<typeof frozenConfigSchema>;

export const runManifestSchema = z
  .strictObject({
    runId: idSchema,
    experimentId: idSchema,
    frozenConfigId: idSchema.nullable(),
    gitCommit: commit,
    conditions: z.array(condition).min(1).refine(distinct, '实验条件重复'),
    seed: z.int().nonnegative(),
    // Older manifests predate the resumable runner.
    execution: z
      .strictObject({
        pool: z.enum(['scratch', 'dev', 'formal']),
        provider: z.enum(['fake', 'deepseek']),
        inputHash: z.hash('sha256'),
        settingsHash: z.hash('sha256'),
        frozenHash: z.hash('sha256').nullable(),
      })
      .optional(),
    affectedCaseIds: ids.optional(),
    startedAt: utcTime,
    endedAt: utcTime.nullable(),
    caseIds: ids.refine((values) => values.length > 0, '运行需要案例 ID'),
  })
  .refine(
    (manifest) =>
      !manifest.endedAt || Date.parse(manifest.endedAt) >= Date.parse(manifest.startedAt),
    { path: ['endedAt'], message: '结束时间早于开始时间' },
  );
export type RunManifest = z.infer<typeof runManifestSchema>;
