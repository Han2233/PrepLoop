import { createHash } from 'node:crypto';
import { z } from 'zod';
import { productReviewPromptRefs, scopedReviewPromptRefs } from '../../agents/reviewer';
import {
  draftSchema,
  mappedBoundarySchema,
  mappedDraftSchema,
  mappedVerificationSchema,
  spokenVerificationSchema,
  evidenceVerificationSchema,
  productVerificationSchema,
  materialBoundarySchema,
  materialCitations,
  verificationSchema,
  scopedEvidenceVerificationSchema,
  scopedVerificationSchema,
} from '../../agents/reviewer/schema';
import { generationParams } from '../../ai/config';
import type { ReviewContext } from './context';
import { matchRequirements, needsDiscovery, usesRequirements } from './requirements';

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
  boundary: call.extend({ output: z.union([mappedBoundarySchema, materialBoundarySchema]) }),
  draft: call.extend({ output: z.union([mappedDraftSchema, draftSchema]) }),
  discovery: call.extend({ output: mappedDraftSchema }),
  verification: call.extend({
    output: z.union([
      mappedVerificationSchema,
      spokenVerificationSchema,
      evidenceVerificationSchema,
      productVerificationSchema,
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
export function reviewSignature(
  context: ReviewContext,
  progress: Pick<ReviewProgress, 'ownerId' | 'reviewId' | 'provider' | 'model'>,
  discovery = true,
) {
  const { ownerId, reviewId, provider, model } = progress;
  return createHash('sha256')
    .update(
      JSON.stringify([
        'review-stages-v2',
        discovery,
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
        generationParams('review.generate', 'json_object', 'review.generate.product'),
        generationParams('review.verify', 'json_object', 'review.verify.product'),
        generationParams(
          'review.verify',
          'json_object',
          usesRequirements(context.materials.reviewScopeMode)
            ? 'review.requirements'
            : 'review.material_boundary',
        ),
        generationParams('review.verify', 'json_object', 'review.locate_material'),
      ]),
    )
    .digest('hex');
}

export function restore(
  context: ReviewContext,
  progress: ReviewProgress,
  discovery = true,
): Snapshot {
  const signature = reviewSignature(context, progress, discovery);
  const saved = snapshot.safeParse(progress.previous).data;
  const material = !!context.qa.questionMaterial;
  const mapped = usesRequirements(context.materials.reviewScopeMode);
  if (saved?.signature !== signature || (material || mapped) !== !!saved.boundary)
    return { signature };
  const boundary = saved.boundary?.output;
  if (mapped !== !!(boundary && 'requirements' in boundary)) return { signature };
  const shouldDiscover =
    discovery &&
    !!boundary &&
    'requirements' in boundary &&
    needsDiscovery(context, matchRequirements(context, boundary));
  const { draft, verification } = saved;
  if (draft && !(mapped ? mappedDraftSchema : draftSchema).safeParse(draft.output).success)
    return { signature };
  const prefix = {
    signature,
    ...(saved.boundary && { boundary: saved.boundary }),
    ...(draft && { draft }),
    ...(shouldDiscover && saved.discovery && { discovery: saved.discovery }),
  };
  if (!draft || !verification || shouldDiscover !== !!saved.discovery) return prefix;
  // Recheck the verifier contract on resume, including coverage of every draft ID.
  const schema = mapped
    ? material
      ? mappedVerificationSchema
      : spokenVerificationSchema
    : context.materials.reviewScopeMode === 'match_question'
      ? material
        ? scopedEvidenceVerificationSchema
        : scopedVerificationSchema
      : material
        ? evidenceVerificationSchema
        : productVerificationSchema;
  const decisions = verification.output.decisions;
  const count = draft.output.findings.length + (saved.discovery?.output.findings.length ?? 0);
  const ids = new Set(decisions.map((d) => d.draftId));
  if (
    !schema.safeParse(verification.output).success ||
    decisions.length !== count ||
    ids.size !== count ||
    decisions.some(({ draftId }) => draftId > count)
  )
    return prefix;
  return saved;
}

export function reviewStages(context: ReviewContext, progress?: ReviewProgress, discovery = true) {
  let saved = progress && restore(context, progress, discovery);
  let writes = Promise.resolve();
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
    // Draft and discovery can complete in either order. A late partial
    // checkpoint must never overwrite its sibling or a verified result.
    const value = snapshot.parse(saved);
    writes = writes.then(() => progress.save(value));
    await writes;
    return result;
  };
}
