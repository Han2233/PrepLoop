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
  productVerificationSchema,
  scopedEvidenceVerificationSchema,
  scopedVerificationSchema,
  materialBoundarySchema,
  materialCitations,
  type MaterialBoundary,
  type CoachInsightOutput,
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
const productVerifyFormat = {
  prompt: evidenceReviewVerifyPrompt,
  schema: productVerificationSchema,
  example: { decisions: [] },
};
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
    productVerifyFormat.prompt,
    productVerifyFormat.schema,
    productVerifyFormat.example,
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

/** Deterministic offline hiring coach insight for FakeLLM demos and tests across any role. */
export function buildOfflineCoachInsight(materials: ReviewerMaterials): CoachInsightOutput {
  const answerText = materials.answerUtteranceIds
    .map((id) => materials.dialogue.find((u) => u.utteranceId === id)?.text ?? '')
    .join(' ')
    .trim();
  const weCount = (answerText.match(/我们/gu) ?? []).length;
  const iCount = (answerText.match(/(?<!我)我(?!们)/gu) ?? []).length;
  const evasive = /没遇到过|量太小|量很小|日活.*两千|没碰到过/u.test(answerText);
  const ownership =
    weCount >= 2 && iCount === 0
      ? ('mostly_we' as const)
      : weCount > 0 && iCount > 0
        ? ('mixed' as const)
        : ('clear_i' as const);
  const starComplete = !evasive && answerText.length >= 60 && ownership !== 'mostly_we';
  const verdict = evasive
    ? ('no_hire' as const)
    : ownership === 'mostly_we' || answerText.length < 40
      ? ('borderline' as const)
      : ('hire' as const);
  const roleLabel = materials.roleName || '目标岗位';
  const rejectionRisk = evasive
    ? '以业务规模小或未遇到过为由回避核心追问，缺少排查与应对框架。'
    : ownership === 'mostly_we'
      ? '过多使用「我们」陈述团队动作，难以判断本人在关键决策中的实际贡献。'
      : answerText.length < 40
        ? '回答偏简短，缺少关键约束条件、方案取舍与可验证结果。'
        : '整体达到基本预期，可在边界权衡与量化验收指标上进一步补强。';
  const structureTip =
    ownership === 'mostly_we'
      ? '把「我们做了」改写为「我负责判断/推进了哪一步」，明确个人职责边界。'
      : '按「先给核心结论 → 拆解约束与取舍 → 补足验证方式或结果」三段式作答。';
  return {
    barSignal: {
      verdict,
      targetLevel: 'mid',
      rejectionRisk,
    },
    deliveryCheck: {
      starComplete,
      ownership,
      structureTip,
    },
    strongRewrite: {
      outline: [
        '先一句话给出针对本题核心问题的明确结论或判断',
        '说明关键约束、备选方案对比以及本人的取舍依据',
        '补充异常边界兜底与可量化的核对/验收指标',
      ],
      spokenScript: `结合${roleLabel}的实际工作场景，我会先明确这一题的核心目标与约束边界。具体落地时，我负责拆解关键问题、对比不同方案的收益与代价，并选定可验证的推进路径；即使之前线上规模不大，我也会先预设峰值或异常边界，明确监控口径和回滚预案，确保结论经得起复核。`,
      deltaNote: '补充了个人主导视角、方案权衡框架与可核对的边界验收步骤，避免笼统表述。',
    },
  };
}

export async function verifyReviewDraft(
  materials: ReviewerMaterials,
  drafts: DraftForVerification[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  options?: ReviewOptions,
) {
  const coachInsight = options?.product ? buildOfflineCoachInsight(materials) : undefined;
  const request = {
    purpose: 'review.verify' as const,
    offlineOutput: () => ({
      decisions: drafts.map(({ draftId }) => ({
        draftId,
        verdict: 'insufficient_evidence' as const,
        reason: '离线模拟未进行语义核验。',
      })),
      ...(coachInsight && { coachInsight }),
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
        : options?.product
          ? await generate({ ...request, ...productVerifyFormat })
          : await generate({ ...request, ...verifyFormat });
  const ids = new Set(result.output.decisions.map((d) => d.draftId));
  if (result.output.decisions.length !== drafts.length || !drafts.every((d) => ids.has(d.draftId)))
    throw new Error('Verification must decide each draft exactly once.');
  return result;
}
