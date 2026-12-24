import { prepareStructuredPrompt } from '../../ai/prompt';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import {
  evidenceReviewDraftPrompt,
  evidenceReviewVerifyPrompt,
  scopedVerifyPrompt,
  materialBoundaryPrompt,
  locateMaterialPrompt,
  reviewDraftPrompt,
  reviewVerifyPrompt,
} from './prompts';
import {
  draftSchema,
  evidenceVerificationSchema,
  scopedEvidenceVerificationSchema,
  scopedVerificationSchema,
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
const scopedExample = { selectedTarget: null, decisions: [] };
export const scopedReviewPromptRefs = {
  scopedVerify: prepareStructuredPrompt(
    scopedVerifyPrompt,
    scopedEvidenceVerificationSchema,
    scopedExample,
  ).promptRef,
  scopedVerifyWithoutMaterial: prepareStructuredPrompt(
    scopedVerifyPrompt,
    scopedVerificationSchema,
    scopedExample,
  ).promptRef,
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

// Product drafts can repeat a reference verbatim. Keep source order and all differing
// claims, qualifications, suggestions and evidence. Never collapse on criterion alone.
function distinct<T>(values: T[]) {
  const keys = new Set<string>();
  return values.filter((value) => {
    const key = JSON.stringify(value);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

export async function generateReviewDraft(
  materials: ReviewerMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  options?: { product: boolean; materialBoundary?: MaterialBoundary },
) {
  const result = await generate({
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
  if (!options?.product) return result;
  const findings = result.output.findings.map((finding) => ({
    ...finding,
    evidence: distinct(finding.evidence),
    passageIds: distinct(finding.passageIds),
  }));
  return { ...result, output: { findings } };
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
  const scoped = options?.product && materials.reviewScopeMode === 'match_question';
  const result = scoped
    ? await generate({
        ...request,
        offlineOutput: () => ({ ...request.offlineOutput(), selectedTarget: null }),
        prompt: scopedVerifyPrompt,
        schema: options.materialBoundary
          ? scopedEvidenceVerificationSchema
          : scopedVerificationSchema,
        example: scopedExample,
      })
    : options?.product && options.materialBoundary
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
