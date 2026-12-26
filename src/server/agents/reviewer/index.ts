import { prepareStructuredPrompt } from '../../ai/prompt';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import {
  requirementPrompt,
  mappedDraftPrompt,
  mappedVerifyPrompt,
  discoverPrompt,
  evidenceReviewDraftPrompt,
  evidenceReviewVerifyPrompt,
  scopedVerifyPrompt,
  materialBoundaryPrompt,
  locateMaterialPrompt,
  reviewDraftPrompt,
  reviewVerifyPrompt,
} from './prompts';
import {
  mappedBoundarySchema,
  mappedDraftSchema,
  mappedVerificationSchema,
  spokenVerificationSchema,
  type Requirement,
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
const mappedBoundaryFormat = {
  prompt: requirementPrompt,
  schema: mappedBoundarySchema,
  example: { ...materialBoundaryFormat.example, requirements: [] },
};
const mappedDraftFormat = {
  prompt: mappedDraftPrompt,
  schema: mappedDraftSchema,
  example: { findings: [] },
};
const discoveryFormat = { ...mappedDraftFormat, prompt: discoverPrompt };
const mappedVerifyFormat = {
  prompt: mappedVerifyPrompt,
  schema: mappedVerificationSchema,
  example: { confirmedRequirements: [], decisions: [], repairChecks: [] },
};

export const productReviewPromptRefs = {
  requirements: prepareStructuredPrompt(
    mappedBoundaryFormat.prompt,
    mappedBoundaryFormat.schema,
    mappedBoundaryFormat.example,
  ).promptRef,
  mappedDraft: prepareStructuredPrompt(
    mappedDraftFormat.prompt,
    mappedDraftFormat.schema,
    mappedDraftFormat.example,
  ).promptRef,
  discovery: prepareStructuredPrompt(
    discoveryFormat.prompt,
    discoveryFormat.schema,
    discoveryFormat.example,
  ).promptRef,
  spokenVerify: prepareStructuredPrompt(
    mappedVerifyFormat.prompt,
    spokenVerificationSchema,
    mappedVerifyFormat.example,
  ).promptRef,
  mappedVerify: prepareStructuredPrompt(
    mappedVerifyFormat.prompt,
    mappedVerifyFormat.schema,
    mappedVerifyFormat.example,
  ).promptRef,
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
  candidates?: ReviewerMaterials['criteria'],
) {
  const criteria = candidates?.map(({ description }, i) => ({
    criterionIndex: i + 1,
    description,
  }));
  return generate({
    purpose: 'review.verify',
    ...(criteria ? mappedBoundaryFormat : materialBoundaryFormat),
    messages: [{ role: 'user', content: JSON.stringify({ question, questionMaterial, criteria }) }],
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

type ReviewOptions = {
  product: boolean;
  materialBoundary?: MaterialBoundary;
  requirements?: Requirement[];
};

export async function discoverReviewErrors(
  materials: ReviewerMaterials,
  requirements: Requirement[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  // No draft, CV, retrieval, inferred answers or examples from the first reader.
  const { questionUtteranceIds, answerUtteranceIds, dialogue, questionMaterial } = materials;
  const request = {
    questionUtteranceIds,
    answerUtteranceIds,
    questionMaterial,
    dialogue: dialogue.filter(
      ({ utteranceId }) =>
        questionUtteranceIds.includes(utteranceId) || answerUtteranceIds.includes(utteranceId),
    ),
    requirements: requirements.map(({ criterionId, requirementId, source, quote }) => ({
      criterionId,
      requirementId,
      source,
      quote,
      skillId: materials.criteria.find((c) => c.criterionId === criterionId)!.skillId,
    })),
  };
  return generate({
    purpose: 'review.generate',
    ...discoveryFormat,
    messages: [{ role: 'user', content: JSON.stringify(request) }],
    ctx,
    signal,
  });
}

export async function generateReviewDraft(
  materials: ReviewerMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  options?: ReviewOptions,
) {
  const result = await generate({
    purpose: 'review.generate',
    ...(options?.requirements
      ? mappedDraftFormat
      : options?.product
        ? evidenceDraftFormat
        : draftFormat),
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          ...materials,
          materialBoundary: options?.materialBoundary,
          requirements: options?.requirements,
        }),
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
  options?: ReviewOptions,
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
        content: JSON.stringify({
          materials,
          drafts,
          materialBoundary: options?.materialBoundary,
          requirements: options?.requirements,
        }),
      },
    ],
    ctx,
    signal,
  };
  const scoped = options?.product && materials.reviewScopeMode === 'match_question';
  const result = options?.requirements
    ? await generate({
        ...request,
        offlineOutput: () => ({ ...request.offlineOutput(), confirmedRequirements: [] }),
        ...mappedVerifyFormat,
        schema: options.materialBoundary ? mappedVerificationSchema : spokenVerificationSchema,
      })
    : scoped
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
