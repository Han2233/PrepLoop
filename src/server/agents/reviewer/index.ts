import { prepareStructuredPrompt } from '../../ai/prompt';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import {
  evidenceReviewDraftPrompt,
  evidenceReviewVerifyPrompt,
  materialBoundaryPrompt,
  locateMaterialPrompt,
  reviewDraftPrompt,
  reviewVerifyPrompt,
} from './prompts';
import {
  draftSchema,
  evidenceVerificationSchema,
  materialBoundarySchema,
  materialCitations,
  type MaterialBoundary,
  verificationSchema,
  type DraftForVerification,
  type ReviewerMaterials,
} from './schema';

const draftFormat = { prompt: reviewDraftPrompt, schema: draftSchema, example: { findings: [] } };
const verifyFormat = {
  prompt: reviewVerifyPrompt,
  schema: verificationSchema,
  example: { decisions: [] },
};
const evidenceDraftFormat = { ...draftFormat, prompt: evidenceReviewDraftPrompt };
const evidenceVerifyFormat = {
  prompt: evidenceReviewVerifyPrompt,
  schema: evidenceVerificationSchema,
  example: { decisions: [] },
};
const materialBoundaryFormat = {
  prompt: materialBoundaryPrompt,
  schema: materialBoundarySchema,
  example: { observable: [], unknown: null },
};
const locateFormat = {
  prompt: locateMaterialPrompt,
  schema: materialCitations,
  example: { citations: [] },
};
export const productReviewPromptRefs = {
  locateMaterial: prepareStructuredPrompt(
    locateFormat.prompt,
    locateFormat.schema,
    locateFormat.example,
  ).promptRef,
  generate: prepareStructuredPrompt(
    evidenceDraftFormat.prompt,
    evidenceDraftFormat.schema,
    evidenceDraftFormat.example,
  ).promptRef,
  verify: prepareStructuredPrompt(
    evidenceVerifyFormat.prompt,
    evidenceVerifyFormat.schema,
    evidenceVerifyFormat.example,
  ).promptRef,
  verifyWithoutMaterial: prepareStructuredPrompt(
    evidenceVerifyFormat.prompt,
    verifyFormat.schema,
    verifyFormat.example,
  ).promptRef,
  materialBoundary: prepareStructuredPrompt(
    materialBoundaryFormat.prompt,
    materialBoundaryFormat.schema,
    materialBoundaryFormat.example,
  ).promptRef,
};

export function locateMaterialCitations(
  material: string,
  claims: { draftId: number; claim: string }[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  return generate({
    purpose: 'review.verify',
    ...locateFormat,
    messages: [{ role: 'user', content: JSON.stringify({ material, claims }) }],
    ctx,
    signal,
  });
}

export function reviewMaterialBoundary(
  question: string[],
  questionMaterial: string,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  return generate({
    purpose: 'review.verify',
    ...materialBoundaryFormat,
    messages: [{ role: 'user', content: JSON.stringify({ question, questionMaterial }) }],
    ctx,
    signal,
  });
}

export const reviewPromptRefs = {
  generate: prepareStructuredPrompt(draftFormat.prompt, draftFormat.schema, draftFormat.example)
    .promptRef,
  verify: prepareStructuredPrompt(verifyFormat.prompt, verifyFormat.schema, verifyFormat.example)
    .promptRef,
};

export function generateReviewDraft(
  materials: ReviewerMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  options?: { product: boolean; materialBoundary?: MaterialBoundary },
) {
  return generate({
    purpose: 'review.generate',
    ...(options?.product ? evidenceDraftFormat : draftFormat),
    messages: [
      {
        role: 'user',
        content: JSON.stringify({ ...materials, materialBoundary: options?.materialBoundary }),
      },
    ],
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
  options?: { product: boolean; materialBoundary?: MaterialBoundary },
) {
  const request = {
    purpose: 'review.verify' as const,
    offlineOutput: () => ({
      decisions: drafts.map(({ draftId }) => ({
        draftId,
        verdict: 'insufficient_evidence' as const,
        reason: '离线模拟未进行语义核验。',
      })),
    }),
    messages: [
      {
        role: 'user' as const,
        content: JSON.stringify({ materials, drafts, materialBoundary: options?.materialBoundary }),
      },
    ],
    ctx,
    signal,
  };
  const result =
    options?.product && options.materialBoundary
      ? await generate({ ...request, ...evidenceVerifyFormat })
      : await generate({
          ...request,
          ...verifyFormat,
          ...(options?.product && { prompt: evidenceVerifyFormat.prompt }),
        });
  const ids = new Set(result.output.decisions.map((d) => d.draftId));
  if (result.output.decisions.length !== drafts.length || !drafts.every((d) => ids.has(d.draftId)))
    throw new Error('Verification must decide each draft exactly once.');
  return result;
}
