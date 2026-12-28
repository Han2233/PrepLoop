import {
  generateReviewDraft,
  discoverReviewErrors,
  reviewMaterialBoundary,
  locateMaterialCitations,
  verifyReviewDraft,
} from '../../agents/reviewer';
import {
  materialEvidenceCheck,
  type ComparisonFinding,
  type ReviewProposal,
} from '../../agents/reviewer/schema';
import type { QuestionCoachInsight } from '../../../lib/review-coach';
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
import {
  approvedRepair,
  practiceFeedback,
  descriptivePrefix,
  matchRequirements,
  needsDiscovery,
  requirementFor,
  usesRequirements,
} from './requirements';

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
    discovery?: boolean;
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
  const { source, retrieval } = context;
  if (!context.hasAnswer)
    return {
      status: 'no_candidate_answer' as const,
      source,
      criteria: usesRequirements(context.materials.reviewScopeMode)
        ? []
        : context.materials.criteria,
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
    options?.discovery,
  );
  const mapped = usesRequirements(context.materials.reviewScopeMode);
  const rawBoundary =
    material || mapped
      ? await stage('boundary', () =>
          reviewMaterialBoundary(
            context.qa.questionUtteranceIds.map((id) => context.utterances.get(id)!.text),
            material ?? '',
            ctx,
            signal,
            generate,
            mapped ? context.materials.criteria : undefined,
          ),
        )
      : undefined;
  const { output: boundaryOutput, ...boundaryCall } = rawBoundary ?? {};
  const materialBoundary =
    material && boundaryOutput
      ? {
          unknown: boundaryOutput.unknown,
          observable: boundaryOutput.observable.filter(({ quote }) => material.includes(quote)),
        }
      : undefined;
  const requirements =
    mapped && boundaryOutput && 'requirements' in boundaryOutput
      ? matchRequirements(context, boundaryOutput)
      : undefined;
  if (mapped && !requirements) throw new Error('Missing material requirements.');
  const materials = requirements
    ? {
        ...context.materials,
        criteria: context.materials.criteria.filter((c) =>
          requirements.some((r) => r.criterionId === c.criterionId),
        ),
      }
    : context.materials;
  const reviewOptions = {
    product: options?.checkMaterialEvidence ?? false,
    materialBoundary,
    requirements,
  };
  const discover =
    options?.discovery !== false && requirements && needsDiscovery(context, requirements);
  // Both readers start with the question and original answer. Neither may see the
  // other's findings until both are persisted; preserve either success on a retry.
  const [initial, independent] = await Promise.allSettled([
    stage('draft', () => generateReviewDraft(materials, ctx, signal, generate, reviewOptions)),
    discover && requirements
      ? stage('discovery', () =>
          discoverReviewErrors(materials, requirements, ctx, signal, generate),
        )
      : undefined,
  ]);
  if (initial.status === 'rejected') throw initial.reason;
  if (independent.status === 'rejected') throw independent.reason;
  const { output: proposals, ...draftCall } = initial.value;
  const { output: additions, ...discoveryCall } = independent.value ?? {};
  const draft = [...proposals.findings, ...(additions?.findings ?? [])].map((proposal, index) => {
    const requirement = requirementFor(requirements, proposal);
    const discovery = index >= proposals.findings.length;
    return {
      draftId: index + 1,
      proposal,
      requirement,
      discovery,
      ...validateFinding(context, proposal, requirement, discovery),
    };
  });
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
  const isRedFlag = (proposal: ReviewProposal) =>
    proposal.issueType === 'knowledge_gap' || proposal.issueType === 'missing_project_detail';
  if (materials.reviewScopeMode === 'match_question') {
    for (const entry of draft) {
      const d = decisions.get(entry.draftId)!;
      if (d.verdict !== 'keep' && d.verdict !== 'revise') continue;
      const activeProposal = d.verdict === 'revise' ? d.replacement : entry.proposal;
      // In product mode, never censor genuine technical/business red flags just because
      // they fell outside the single selectedTarget criterion.
      if (
        reviewOptions.product &&
        isRedFlag(activeProposal) &&
        materials.criteria.some((c) => c.criterionId === activeProposal.criterionId)
      )
        continue;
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
  const confirmed = new Set(
    'confirmedRequirements' in verification ? verification.confirmedRequirements : [],
  );
  if (requirements) {
    for (const entry of draft) {
      const decision = decisions.get(entry.draftId)!;
      if (decision.verdict !== 'keep' && decision.verdict !== 'revise') continue;
      if (
        !entry.requirement ||
        !confirmed.has(entry.requirement.requirementId) ||
        (decision.verdict === 'revise' &&
          decision.replacement.criterionId !== entry.requirement.criterionId)
      )
        decisions.set(entry.draftId, {
          draftId: entry.draftId,
          verdict: 'withdraw',
          reason: '未能从本轮题目确认这一要求，不计入练习结果。',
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
          decision.verdict === 'revise'
            ? validateFinding(
                context,
                decision.replacement,
                original.requirement,
                original.discovery,
              )
            : original;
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
      decision.verdict === 'revise'
        ? validateFinding(context, decision.replacement, original.requirement, original.discovery)
        : original;
    const accepted = decision.verdict === 'keep' || decision.verdict === 'revise';
    const missingReplay = accepted && checked.finding?.demonstration && !decision.replay;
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
    const quantityProblem =
      accepted && checked.finding
        ? quantityError(
            context,
            checked.finding,
            decision.quantityCheck,
            mapped && evidenceCheck?.relation === 'supported'
              ? evidenceCheck.materialQuote
              : undefined,
          )
        : undefined;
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
    const validated = accepted && !validationErrors.length ? checked.finding : null;
    // In product mode, preserve actionable coaching advice instead of stripping fixes
    // through the 3-counterexample repair guillotine.
    const needsRepair =
      mapped && !reviewOptions.product && validated?.issueType === 'knowledge_gap';
    const repair =
      mapped && validated?.issueType === 'knowledge_gap' && 'repairChecks' in verification
        ? approvedRepair(verification.repairChecks, original.draftId, validated.suggestion)
        : undefined;
    const practiceOnly = needsRepair && !repair;
    const candidate = practiceOnly ? { ...validated, ...practiceFeedback(validated) } : validated;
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
    const publicReason =
      mapped && !reviewOptions.product
        ? descriptivePrefix(decision.reason, checked.finding?.suggestion) ||
          (finding ? '已核对提问和回答中的原话。' : '这项判断没有作为独立反馈保留。')
        : decision.reason;
    return {
      draftId: original.draftId,
      decision: {
        ...decision,
        ...restored,
        ...(requirements && {
          ...(repair
            ? { repairStatus: 'checked' as const, repair }
            : needsRepair
              ? { repairStatus: 'practice_only' as const }
              : {}),
          source: original.discovery ? ('discovery' as const) : ('draft' as const),
          ...(original.requirement && { requirement: original.requirement }),
        }),
      },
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
                  : practiceOnly
                    ? '这条判断有依据，具体改法还需要换条件验证。'
                    : publicReason,
      finding,
      validationErrors,
      nextAction: type && finding ? { type, instruction: finding.suggestion! } : null,
    };
  });
  // Anonymous stage-level export. Text and literal quotes stay with the
  // owner-scoped item; diagnostic links use only numbers and reason codes.
  const publishedCriteria = requirements
    ? materials.criteria.filter((c) =>
        requirements.some((r) => r.criterionId === c.criterionId && confirmed.has(r.requirementId)),
      )
    : materials.criteria;
  const coverage = reviewOptions.product
    ? {
        requirements:
          requirements?.map(({ requirementId, criterionIndex, criterionId, source }) => ({
            requirementId,
            criterionIndex,
            publishedIndex: publishedCriteria.findIndex((c) => c.criterionId === criterionId) + 1,
            source,
            confirmed: confirmed.has(requirementId),
          })) ?? [],
        discardedRequirements:
          boundaryOutput && 'requirements' in boundaryOutput
            ? boundaryOutput.requirements.length - (requirements?.length ?? 0)
            : 0,
        entries: draft.map((entry, index) => {
          const final = verified[index]!;
          const originalVerdict = verification.decisions.find(
            (d) => d.draftId === entry.draftId,
          )!.verdict;
          const accepted = originalVerdict === 'keep' || originalVerdict === 'revise';
          return {
            draftId: entry.draftId,
            source: entry.discovery ? 'discovery' : 'draft',
            requirementId: entry.requirement?.requirementId ?? null,
            criterionIndex:
              context.materials.criteria.findIndex(
                (c) => c.criterionId === entry.proposal.criterionId,
              ) + 1,
            initialIssue: entry.proposal.issueType,
            initialErrors: entry.validationErrors,
            verifier: originalVerdict,
            repairStatus:
              'repairStatus' in final.decision ? (final.decision.repairStatus ?? null) : null,
            finalIssue: final.finding?.issueType ?? null,
            finalErrors: final.validationErrors,
            outcome: final.finding
              ? final.verdict === 'revise'
                ? 'revised'
                : 'kept'
              : accepted && final.decision.verdict === 'withdraw'
                ? 'unmatched'
                : accepted && final.verdict === 'withdraw'
                  ? 'duplicate'
                  : accepted
                    ? 'validation_failed'
                    : final.verdict,
          };
        }),
      }
    : undefined;
  const coachInsight: QuestionCoachInsight | null =
    reviewOptions.product && 'coachInsight' in verification && verification.coachInsight
      ? { qaItemId: source.qaItemId, ...verification.coachInsight }
      : null;
  const calls = [
    ...(boundaryOutput
      ? [
          {
            purpose: 'review.verify' as const,
            params: generationParams(
              'review.verify',
              'json_object',
              mapped ? 'review.requirements' : 'review.material_boundary',
            ),
            ...(boundaryCall as Omit<NonNullable<typeof rawBoundary>, 'output'>),
          },
        ]
      : []),
    {
      purpose: 'review.generate' as const,
      params: generationParams(
        'review.generate',
        'json_object',
        reviewOptions.product ? 'review.generate.product' : undefined,
      ),
      ...draftCall,
      ...(coverage && { coverage }),
    },
    ...(independent.value
      ? [
          {
            purpose: 'review.generate' as const,
            params: generationParams('review.generate', 'json_object', 'review.discover'),
            ...(discoveryCall as Omit<ReviewStages['discovery'], 'output'>),
          },
        ]
      : []),
    {
      purpose: 'review.verify' as const,
      params: generationParams(
        'review.verify',
        'json_object',
        reviewOptions.product ? 'review.verify.product' : undefined,
      ),
      ...verifyCall,
      ...(coachInsight && { coachInsight }),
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
    ...(coverage && { coverage }),
    ...(coachInsight && { coachInsight }),
    source,
    criteria: publishedCriteria,
    retrieval,
    draft: draft.map(({ draftId, proposal, finding, validationErrors }) => ({
      draftId,
      proposal,
      finding,
      validationErrors,
    })),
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
