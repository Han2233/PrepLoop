import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { reviewDraftPrompt, reviewVerifyPrompt } from './prompts';
import {
  draftSchema,
  verificationSchema,
  type DraftForVerification,
  type ReviewerMaterials,
} from './schema';

export function generateReviewDraft(
  materials: ReviewerMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  return generate({
    purpose: 'review.generate',
    prompt: reviewDraftPrompt,
    schema: draftSchema,
    example: { findings: [] },
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
}

export async function verifyReviewDraft(
  materials: ReviewerMaterials,
  drafts: DraftForVerification[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const result = await generate({
    purpose: 'review.verify',
    prompt: reviewVerifyPrompt,
    schema: verificationSchema,
    example: { decisions: [] },
    offlineOutput: () => ({
      decisions: drafts.map(({ draftId }) => ({
        draftId,
        verdict: 'insufficient_evidence' as const,
        reason: '离线模拟未进行语义核验。',
      })),
    }),
    messages: [{ role: 'user', content: JSON.stringify({ materials, drafts }) }],
    ctx,
    signal,
  });
  const ids = new Set(result.output.decisions.map((d) => d.draftId));
  if (result.output.decisions.length !== drafts.length || !drafts.every((d) => ids.has(d.draftId)))
    throw new Error('Verification must decide each draft exactly once.');
  return result;
}
