import { createHash } from 'node:crypto';
import { z } from 'zod';
import { productReviewPromptRefs, scopedReviewPromptRefs } from '../../agents/reviewer';
import {
  draftSchema,
  evidenceVerificationSchema,
  materialBoundarySchema,
  materialCitations,
  verificationSchema,
  scopedEvidenceVerificationSchema,
  scopedVerificationSchema,
} from '../../agents/reviewer/schema';
import { generationParams } from '../../ai/config';
import type { ReviewContext } from './context';

const tokens = z.int().nonnegative().nullable();
const call = z.strictObject({
  usage: z.strictObject({
    cacheHitInputTokens: tokens,
    cacheMissInputTokens: tokens,
    outputTokens: tokens,
    reasoningTokens: tokens,
  }),
  costUsd: z.number().nullable(),
  latencyMs: z.number().nonnegative(),
  requestedModel: z.string(),
  responseModel: z.string().nullable(),
  systemFingerprint: z.string().nullable(),
  promptRef: z.string(),
  invocationId: z.uuid(),
  attempt: z.int().positive(),
});
const stages = z.strictObject({
  boundary: call.extend({ output: materialBoundarySchema }),
  draft: call.extend({ output: draftSchema }),
  verification: call.extend({
    output: z.union([
      evidenceVerificationSchema,
      verificationSchema,
      scopedVerificationSchema,
      scopedEvidenceVerificationSchema,
    ]),
  }),
  citations: call.extend({ output: materialCitations }),
});
export type ReviewStages = z.infer<typeof stages>;
const snapshot = stages.partial().extend({ signature: z.string() });
type Snapshot = Partial<ReviewStages> & { signature: string };

export interface ReviewProgress {
  ownerId: string;
  reviewId: string;
  model: string;
  provider: string;
  previous: unknown;
  stage?: (key: keyof ReviewStages, cached: boolean) => (() => void) | undefined;
  save: (value: Snapshot) => Promise<void>;
}

// Persist only validated calls. Keep the inputs, including the private documents, out of job state.
function restore(context: ReviewContext, progress: ReviewProgress): Snapshot {
  const { ownerId, reviewId, provider, model } = progress;
  const signature = createHash('sha256')
    .update(
      JSON.stringify([
        'review-stages-v1',
        ownerId,
        reviewId,
        provider,
        model,
        context.qa,
        context.source,
        context.materials,
        context.retrieval,
        productReviewPromptRefs,
        ...(context.materials.reviewScopeMode === 'match_question' ? [scopedReviewPromptRefs] : []),
        generationParams('review.generate', 'json_object'),
        generationParams('review.verify', 'json_object'),
        generationParams('review.verify', 'json_object', 'review.material_boundary'),
        generationParams('review.verify', 'json_object', 'review.locate_material'),
      ]),
    )
    .digest('hex');
  const saved = snapshot.safeParse(progress.previous).data;
  const material = !!context.qa.questionMaterial;
  if (saved?.signature !== signature || material !== !!saved.boundary) return { signature };
  const { draft, verification } = saved;
  const prefix = {
    signature,
    ...(saved.boundary && { boundary: saved.boundary }),
    ...(draft && { draft }),
  };
  if (!draft || !verification) return prefix;
  // Recheck the verifier contract on resume, including coverage of every draft ID.
  const schema =
    context.materials.reviewScopeMode === 'match_question'
      ? material
        ? scopedEvidenceVerificationSchema
        : scopedVerificationSchema
      : material
        ? evidenceVerificationSchema
        : verificationSchema;
  const decisions = verification.output.decisions;
  const ids = new Set(decisions.map((d) => d.draftId));
  if (
    !schema.safeParse(verification.output).success ||
    decisions.length !== draft.output.findings.length ||
    !draft.output.findings.every((_, i) => ids.has(i + 1))
  )
    return prefix;
  return saved;
}

export function reviewStages(context: ReviewContext, progress?: ReviewProgress) {
  let saved = progress && restore(context, progress);
  return async <K extends keyof ReviewStages>(
    key: K,
    run: () => Promise<ReviewStages[K]>,
  ): Promise<ReviewStages[K]> => {
    if (!progress || !saved) return run();
    const cached: Partial<ReviewStages> = saved;
    const hit = cached[key];
    const stop = progress.stage?.(key, !!hit);
    if (hit) return hit;
    const result = await run().finally(stop);
    saved = { ...saved, [key]: result };
    await progress.save(snapshot.parse(saved));
    return result;
  };
}
