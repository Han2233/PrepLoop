import {
  generateReviewDraft,
  reviewMaterialBoundary,
  locateMaterialCitations,
  verifyReviewDraft,
} from '../../agents/reviewer';
import { materialEvidenceCheck, type ComparisonFinding } from '../../agents/reviewer/schema';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { ModelCallError } from '../../ai/types';
import { generationParams } from '../../ai/config';
import type { ReviewScopeMode } from '../interview-review-scope';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import type { PublicCard } from '../../domain/public-card';
import { reviewAction } from '../../domain/review-action';
import { reviewStages, type ReviewProgress, type ReviewStages } from './checkpoint';
import { prepareReview, type ReviewInput } from './context';
import { quantityError, unsupportedDerivation } from './quantity-check';
import { validateFinding } from './validate-finding';

export type { ReviewInput } from './context';

/** Review one QA item in its immutable revision. The caller supplies scoped data and call accounting. */
export async function runReview(
  input: ReviewInput,
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
  options?: {
    reviewScopeMode?: ReviewScopeMode;
    checkMaterialEvidence: boolean;
    pinnedCard?: PublicCard;
    progress?: ReviewProgress;
  },
) {
  signal?.throwIfAborted();
  const context = prepareReview(
    input,
    role,
    cards,
    options?.pinnedCard,
    options?.checkMaterialEvidence ? options.reviewScopeMode : undefined,
  );
  const { source, materials, retrieval } = context;
  if (!context.hasAnswer)
    return {
      status: 'no_candidate_answer' as const,
      source,
      criteria: materials.criteria,
      retrieval,
      draft: [],
      verified: [],
      findings: [],
      calls: [],
    };

  const material = options?.checkMaterialEvidence ? context.qa.questionMaterial : undefined;
  const stage = reviewStages(
    context,
    options?.checkMaterialEvidence ? options.progress : undefined,
  );
  const rawBoundary = material
    ? await stage('boundary', () =>
        reviewMaterialBoundary(
          context.qa.questionUtteranceIds.map((id) => context.utterances.get(id)!.text),
          material,
          ctx,
          signal,
          generate,
        ),
      )
    : undefined;
  const { output: boundaryOutput, ...boundaryCall } = rawBoundary ?? {};
  const materialBoundary =
    material && boundaryOutput
      ? {
          ...boundaryOutput,
          observable: boundaryOutput.observable.filter(({ quote }) => material.includes(quote)),
        }
      : undefined;
  const reviewOptions = { product: options?.checkMaterialEvidence ?? false, materialBoundary };

  const { output: proposals, ...draftCall } = await stage('draft', () =>
    generateReviewDraft(materials, ctx, signal, generate, reviewOptions),
  );
  const draft = proposals.findings.map((proposal, index) => ({
    draftId: index + 1,
    proposal,
    ...validateFinding(context, proposal),
  }));
  signal?.throwIfAborted();
  const { output: verification, ...verifyCall } = await stage('verification', () =>
    verifyReviewDraft(
      materials,
      draft.map(({ draftId, proposal, validationErrors }) => ({
        draftId,
        proposal,
        validationErrors,
      })),
      ctx,
      signal,
      generate,
      reviewOptions,
    ),
  );
  signal?.throwIfAborted();
  // The verifier may accept more than one proposed criterion, or switch one in a
  // replacement. Enforce the single question-grounded choice before any citation
  // recovery; this also applies when replaying a saved verification.
  const target = 'selectedTarget' in verification ? verification.selectedTarget : null;
  const selectedId =
    target &&
    materials.criteria.some((c) => c.criterionId === target.criterionId) &&
    /[\p{L}\p{N}]/u.test(target.questionQuote) &&
    context.qa.questionUtteranceIds.filter((id) => {
      const line = context.utterances.get(id);
      return line?.speakerRole === 'interviewer' && line.text.includes(target.questionQuote);
    }).length === 1
      ? target.criterionId
      : null;
  const decisions = new Map(verification.decisions.map((d) => [d.draftId, d]));
  if (materials.reviewScopeMode === 'match_question') {
    for (const entry of draft) {
      const d = decisions.get(entry.draftId)!;
      if (d.verdict !== 'keep' && d.verdict !== 'revise') continue;
      if (
        entry.proposal.criterionId !== selectedId ||
        (d.verdict === 'revise' && d.replacement.criterionId !== selectedId)
      )
        decisions.set(entry.draftId, {
          draftId: entry.draftId,
          verdict: 'withdraw',
          reason: '无法确认这项评价是本轮明确问到的内容，不计入练习结果。',
        });
    }
  }
  // Recheck only a failed literal citation, never retry a substantive rejection.
  // Do not send documents, candidate answers or the earlier (possibly false) quote.
  const claims = material
    ? draft.flatMap((original) => {
        const decision = decisions.get(original.draftId)!;
        const check =
          'evidenceCheck' in decision
            ? materialEvidenceCheck.safeParse(decision.evidenceCheck).data
            : undefined;
        if (check?.relation !== 'supported' || material.includes(check.materialQuote)) return [];
        const checked =
          decision.verdict === 'revise' ? validateFinding(context, decision.replacement) : original;
        return checked.finding && !checked.validationErrors.length
          ? [{ draftId: original.draftId, claim: checked.finding.claim }]
          : [];
      })
    : [];
  let located: ReviewStages['citations'] | undefined;
  if (material && claims.length) {
    const deadline = AbortSignal.timeout(12000);
    try {
      located = await stage('citations', () =>
        locateMaterialCitations(
          material,
          claims,
          ctx,
          signal ? AbortSignal.any([signal, deadline]) : deadline,
          generate,
        ),
      );
    } catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof ModelCallError) && !deadline.aborted) throw error;
    }
    signal?.throwIfAborted();
  }
  const { output: corrections, ...locateCall } = located ?? {};
  const citations = corrections?.citations ?? [];
  const exactSet =
    citations.length === claims.length &&
    claims.every((c) => citations.filter((q) => q.draftId === c.draftId).length === 1);
  // The verifier may revise identical proposals in different ways. Retain all draft IDs
  // and verdicts for audit, then suppress only exact duplicate accepted outcomes.
  const acceptedKeys = new Set<string>();
  const verified = draft.map((original) => {
    const decision = decisions.get(original.draftId)!;
    const checked =
      decision.verdict === 'revise' ? validateFinding(context, decision.replacement) : original;
    const accepted = decision.verdict === 'keep' || decision.verdict === 'revise';
    const missingReplay = accepted && checked.finding?.demonstration && !decision.replay;
    const quantityProblem =
      accepted && checked.finding
        ? quantityError(context, checked.finding, decision.quantityCheck)
        : undefined;
    const check = 'evidenceCheck' in decision ? decision.evidenceCheck : undefined;
    const before = materialEvidenceCheck.safeParse(check).data;
    const replacement =
      exactSet && citations.find((c) => c.draftId === original.draftId)?.materialQuote;
    const restored =
      before?.relation === 'supported' && replacement && material?.includes(replacement)
        ? {
            originalMaterialQuote: before.materialQuote,
            evidenceCheck: { relation: 'supported' as const, materialQuote: replacement },
          }
        : undefined;
    const evidenceCheck = restored?.evidenceCheck ?? before;
    const materialProblem =
      accepted &&
      material &&
      (!evidenceCheck ||
        evidenceCheck.relation === 'undetermined' ||
        (evidenceCheck.relation === 'supported' &&
          !material.includes(evidenceCheck.materialQuote)));
    const overclaim =
      reviewOptions.product &&
      accepted &&
      checked.finding &&
      unsupportedDerivation(context, checked.finding.claim);
    const validationErrors = [...checked.validationErrors];
    if (overclaim) validationErrors.push('unsupported_derivation');
    if (materialProblem) validationErrors.push('invalid_material_evidence');
    if (missingReplay) validationErrors.push('missing_independent_replay');
    if (quantityProblem) validationErrors.push(quantityProblem);
    const candidate = accepted && !validationErrors.length ? checked.finding : null;
    const key = reviewOptions.product && candidate ? JSON.stringify(candidate) : undefined;
    const duplicate = key !== undefined && acceptedKeys.has(key);
    if (key) acceptedKeys.add(key);
    const finding = duplicate ? null : candidate;
    const verdict = duplicate
      ? ('withdraw' as const)
      : accepted && !finding
        ? ('insufficient_evidence' as const)
        : decision.verdict;
    const type = reviewAction(verdict, finding?.issueType ?? null);
    return {
      draftId: original.draftId,
      decision: restored ? { ...decision, ...restored } : decision,
      verdict,
      reason: duplicate
        ? '相同依据和结论已在本题保留，不重复计入。'
        : overclaim
          ? '系统无法确认推导步骤来自你的回答，本条不计入练习结果。'
          : materialProblem
            ? evidenceCheck?.relation === 'undetermined'
              ? '题面材料不足以判断这一点，本条不计入练习结果。'
              : '系统未能核对这条评价引用的材料，本条不计入练习结果。'
            : quantityProblem
              ? '这条反馈的数量关系没有通过复算，请对照本题条件和回答核实。'
              : missingReplay
                ? '缺少反例的独立复算，无法确认这条判断。'
                : accepted && !finding
                  ? '引用校验未通过，无法确认这条判断。'
                  : decision.reason,
      finding,
      validationErrors,
      nextAction: type && finding ? { type, instruction: finding.suggestion! } : null,
    };
  });
  const calls = [
    ...(boundaryOutput
      ? [
          {
            purpose: 'review.verify' as const,
            params: generationParams('review.verify', 'json_object', 'review.material_boundary'),
            ...(boundaryCall as Omit<NonNullable<typeof rawBoundary>, 'output'>),
          },
        ]
      : []),
    {
      purpose: 'review.generate' as const,
      params: generationParams('review.generate', 'json_object'),
      ...draftCall,
    },
    {
      purpose: 'review.verify' as const,
      params: generationParams('review.verify', 'json_object'),
      ...verifyCall,
    },
    ...(located
      ? [
          {
            purpose: 'review.verify' as const,
            params: generationParams('review.verify', 'json_object', 'review.locate_material'),
            ...(locateCall as Omit<NonNullable<typeof located>, 'output'>),
          },
        ]
      : []),
  ];
  return {
    status: 'reviewed' as const,
    source,
    criteria: materials.criteria,
    retrieval,
    draft,
    verified,
    findings: verified.flatMap<ComparisonFinding>(({ finding }) =>
      finding
        ? [{ claim: finding.claim, issueType: finding.issueType, suggestion: finding.suggestion }]
        : [],
    ),
    calls,
  };
}

export type ReviewResult = Awaited<ReturnType<typeof runReview>>;
