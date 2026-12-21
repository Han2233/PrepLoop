import { generateReviewDraft, verifyReviewDraft } from '../../agents/reviewer';
import type { ComparisonFinding } from '../../agents/reviewer/schema';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { generationParams } from '../../ai/config';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import { reviewAction } from '../../domain/review-action';
import { prepareReview, type ReviewInput } from './context';
import { quantityError } from './quantity-check';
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
) {
  signal?.throwIfAborted();
  const context = prepareReview(input, role, cards);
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

  const { output: proposals, ...draftCall } = await generateReviewDraft(
    materials,
    ctx,
    signal,
    generate,
  );
  const draft = proposals.findings.map((proposal, index) => ({
    draftId: index + 1,
    proposal,
    ...validateFinding(context, proposal),
  }));
  signal?.throwIfAborted();
  const { output: verification, ...verifyCall } = await verifyReviewDraft(
    materials,
    draft.map(({ draftId, proposal, validationErrors }) => ({
      draftId,
      proposal,
      validationErrors,
    })),
    ctx,
    signal,
    generate,
  );
  signal?.throwIfAborted();
  const decisions = new Map(verification.decisions.map((d) => [d.draftId, d]));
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
    const validationErrors = [...checked.validationErrors];
    if (missingReplay) validationErrors.push('missing_independent_replay');
    if (quantityProblem) validationErrors.push(quantityProblem);
    const finding = accepted && !validationErrors.length ? checked.finding : null;
    const verdict = accepted && !finding ? 'insufficient_evidence' : decision.verdict;
    const type = reviewAction(verdict, finding?.issueType ?? null);
    return {
      draftId: original.draftId,
      decision,
      verdict,
      reason: quantityProblem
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
