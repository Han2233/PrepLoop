import {
  alignVerdictWithScore,
  buildRubricScore,
  type QuestionCoachInsight,
  type RubricScore,
} from '../../../lib/review-coach';
import { classifyRoleArchetype } from '../../../lib/role-archetype';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { generationParams } from '../../ai/config';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import type { PublicCard } from '../../domain/public-card';
import { reviewAction } from '../../domain/review-action';
import {
  reviewProductAnswer,
  type PriorAttemptContext,
  type ProductFindingProposal,
} from '../../agents/reviewer/product';
import type { ComparisonFinding, ReviewProposal } from '../../agents/reviewer/schema';
import type { ReviewScopeMode } from '../interview-review-scope';
import { prepareReview, type ReviewContext, type ReviewInput } from './context';

type SourceUtterance = ReviewContext['qa']['utterances'][number];

function audioRange(u: SourceUtterance) {
  if (
    u.timingPrecision === 'none' ||
    !u.mediaAssetId ||
    u.startMs == null ||
    u.endMs == null ||
    u.endMs <= u.startMs
  )
    return null;
  return {
    mediaAssetId: u.mediaAssetId,
    precision: u.timingPrecision,
    startMs: u.startMs,
    endMs: u.endMs,
  };
}

/**
 * Locates `quote` inside `sourceText`, first via exact substring match and then via
 * punctuation/whitespace-tolerant index mapping that always returns the exact verbatim
 * slice from `sourceText` (never fabricating characters).
 */
export function locateQuoteSpan(
  sourceText: string,
  rawQuote: string,
): { charStart: number; charEnd: number; quote: string } | null {
  const exact = sourceText.indexOf(rawQuote);
  if (exact >= 0) {
    return { charStart: exact, charEnd: exact + rawQuote.length, quote: rawQuote };
  }
  const trimmed = rawQuote.trim();
  if (trimmed && trimmed !== rawQuote) {
    const trimmedIdx = sourceText.indexOf(trimmed);
    if (trimmedIdx >= 0) {
      return { charStart: trimmedIdx, charEnd: trimmedIdx + trimmed.length, quote: trimmed };
    }
  }
  // Build normalized character -> original UTF-16 offset map for punctuation/space drift.
  const normChars: string[] = [];
  const origOffsets: number[] = [];
  for (let i = 0; i < sourceText.length; i++) {
    const ch = sourceText[i]!;
    if (/[\p{P}\s]/u.test(ch)) continue;
    normChars.push(ch.normalize('NFKC').toLowerCase());
    origOffsets.push(i);
  }
  const normNeedle = trimmed
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');
  if (normNeedle.length < 4) return null;
  const normHaystack = normChars.join('');
  const matchIdx = normHaystack.indexOf(normNeedle);
  if (matchIdx < 0) return null;
  const charStart = origOffsets[matchIdx]!;
  const lastOffset = origOffsets[matchIdx + normNeedle.length - 1]!;
  const charEnd = lastOffset + 1;
  return {
    charStart,
    charEnd,
    quote: sourceText.slice(charStart, charEnd),
  };
}

function resolveCriterion(
  context: ReviewContext,
  role: RoleConfig,
  requestedCriterionId: string | null | undefined,
): { skillId: string; criterionId: string; description: string } {
  const direct = requestedCriterionId
    ? context.materials.criteria.find((c) => c.criterionId === requestedCriterionId)
    : undefined;
  if (direct) return direct;

  const fromRole = requestedCriterionId
    ? role.criteria.find((c) => !c.deprecated && c.criterionId === requestedCriterionId)
    : undefined;
  if (fromRole) {
    return {
      skillId: fromRole.skillId,
      criterionId: fromRole.criterionId,
      description: fromRole.description,
    };
  }

  const primaryCriterion = context.materials.criteria[0];
  if (primaryCriterion) return primaryCriterion;

  const fallbackSkillId =
    context.qa.skillIds[0] ?? role.skills[0]?.topics[0]?.skillId ?? role.roleId + '.general';
  return {
    skillId: fallbackSkillId,
    criterionId: fallbackSkillId + '.general',
    description: '结合实际问题考察核心判断、边界分析与表达清晰度',
  };
}

function groundProductFinding(
  context: ReviewContext,
  role: RoleConfig,
  raw: ProductFindingProposal,
) {
  const { qa, utterances, retrieval } = context;
  const resolved = resolveCriterion(context, role, raw.criterionId);
  const errors: string[] = [];

  const evidence = raw.evidence.flatMap(({ utteranceId, quote }, index) => {
    const u = utterances.get(utteranceId);
    if (!u) {
      // Fallback: if model swapped utteranceId slightly, search target answer utterances.
      for (const answerId of qa.answerUtteranceIds) {
        const candidateUtterance = utterances.get(answerId);
        if (!candidateUtterance || candidateUtterance.speakerRole !== 'candidate') continue;
        const located = locateQuoteSpan(candidateUtterance.text, quote);
        if (located) {
          return [
            {
              revisionId: qa.revisionId,
              utteranceId: answerId,
              quote: located.quote,
              charStart: located.charStart,
              charEnd: located.charEnd,
              audio: audioRange(candidateUtterance),
            },
          ];
        }
      }
      errors.push(`evidence[${index}]:unknown_utterance`);
      return [];
    }
    if (u.speakerRole !== 'candidate') {
      errors.push(`evidence[${index}]:not_candidate`);
      return [];
    }
    const located = locateQuoteSpan(u.text, quote);
    if (!located) {
      errors.push(`evidence[${index}]:quote_not_found`);
      return [];
    }
    return [
      {
        revisionId: qa.revisionId,
        utteranceId,
        quote: located.quote,
        charStart: located.charStart,
        charEnd: located.charEnd,
        audio: audioRange(u),
      },
    ];
  });

  if (!evidence.some((span) => qa.answerUtteranceIds.includes(span.utteranceId))) {
    errors.push('missing_target_answer_evidence');
  }

  const references = raw.passageIds.flatMap((passageId) => {
    const hit = retrieval.hits.find((h) => h.passageId === passageId);
    return hit ? [{ cardId: hit.cardId, cardVersion: hit.cardVersion, passageId }] : [];
  });

  const proposal: ReviewProposal = {
    skillId: resolved.skillId,
    criterionId: resolved.criterionId,
    issueType: raw.issueType,
    claim: raw.claim,
    ...(raw.mistakenQuote ? { mistakenQuote: raw.mistakenQuote } : {}),
    evidence: evidence.length
      ? evidence.map(({ utteranceId, quote }) => ({ utteranceId, quote }))
      : raw.evidence,
    passageIds: references.map((r) => r.passageId),
    suggestion: raw.suggestion,
  };

  if (errors.length > 0) {
    return {
      resolved,
      proposal,
      finding: null,
      validationErrors: errors,
    };
  }

  return {
    resolved,
    proposal,
    finding: {
      qaItemId: qa.qaItemId,
      skillId: resolved.skillId,
      criterionId: resolved.criterionId,
      issueType: raw.issueType,
      claim: raw.claim,
      evidence,
      references,
      suggestion: raw.suggestion,
    },
    validationErrors: [] as string[],
  };
}

export interface ProductReviewPriorAttempt extends PriorAttemptContext {
  score: RubricScore;
  gapCount: number;
}

/**
 * Unified v2 product review pipeline:
 * Runs one uncapped thinking call (`review.product`) producing grounded findings + 4-dimension
 * rubric scores + hiring coach insight from the same reasoning pass (zero split-brain), then runs
 * strict programmatic quote/audio/reference grounding, verdict-score alignment, and retake delta
 * computation. Completely isolated from frozen `eval/` runners.
 */
export async function runProductReview(
  input: ReviewInput,
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
  options?: {
    reviewScopeMode?: ReviewScopeMode;
    pinnedCard?: PublicCard;
    priorAttempt?: ProductReviewPriorAttempt;
  },
) {
  signal?.throwIfAborted();
  const context = prepareReview(input, role, cards, options?.pinnedCard, options?.reviewScopeMode);
  const { source, retrieval } = context;
  if (!context.hasAnswer) {
    return {
      status: 'no_candidate_answer' as const,
      source,
      criteria: context.materials.criteria,
      retrieval,
      draft: [],
      verified: [],
      findings: [],
      calls: [],
    };
  }

  // Pass only qualitative prior gaps & answer excerpt to the LLM (never prior numeric score)
  // so scoring remains anchored to the objective rubric rather than rubber-stamping "+5 points".
  const materialsWithPrior = options?.priorAttempt
    ? {
        ...context.materials,
        priorAttempt: {
          priorAnswerExcerpt: options.priorAttempt.priorAnswerExcerpt,
          priorGaps: options.priorAttempt.priorGaps,
        },
      }
    : context.materials;

  const { output, ...reviewCall } = await reviewProductAnswer(
    materialsWithPrior,
    ctx,
    signal,
    generate,
  );
  signal?.throwIfAborted();

  const criteriaMap = new Map(context.materials.criteria.map((c) => [c.criterionId, c]));
  const grounded = output.findings.map((raw, index) => {
    const item = groundProductFinding(context, role, raw);
    if (!criteriaMap.has(item.resolved.criterionId)) {
      criteriaMap.set(item.resolved.criterionId, item.resolved);
    }
    return {
      draftId: index + 1,
      proposal: item.proposal,
      finding: item.finding,
      validationErrors: item.validationErrors,
    };
  });

  const verified = grounded.map((entry) => {
    if (!entry.finding) {
      return {
        draftId: entry.draftId,
        verdict: 'insufficient_evidence' as const,
        reason: '模型引文未能在当前候选人发言中精确定位，已按不伪造原话规则跳过。',
        decision: {
          draftId: entry.draftId,
          verdict: 'insufficient_evidence' as const,
          reason: 'quote_ungrounded',
        },
        finding: null,
        validationErrors: entry.validationErrors,
        nextAction: null,
      };
    }
    const actionType = reviewAction('keep', entry.finding.issueType);
    const nextAction =
      actionType && entry.finding.suggestion
        ? { type: actionType, instruction: entry.finding.suggestion }
        : null;
    return {
      draftId: entry.draftId,
      verdict: 'keep' as const,
      reason: '已锚定本轮原话与岗位考察要点。',
      decision: {
        draftId: entry.draftId,
        verdict: 'keep' as const,
        reason: 'grounded_product_review',
      },
      finding: entry.finding,
      validationErrors: [] as string[],
      nextAction,
    };
  });

  const archetype = classifyRoleArchetype({ roleId: role.roleId, title: role.name });
  const blockingGapCount = verified.filter(
    (v) => v.verdict === 'keep' && v.finding && v.finding.issueType !== null,
  ).length;
  const rubricScore = buildRubricScore(archetype, output.dimensionScores, {
    blockingGapCount,
    ...(options?.priorAttempt
      ? {
          prior: {
            score: options.priorAttempt.score,
            gapCount: options.priorAttempt.gapCount,
            attribution: output.progressAttribution,
          },
        }
      : {}),
  });
  const alignedVerdict = alignVerdictWithScore(rubricScore.total, blockingGapCount);

  const coachInsight: QuestionCoachInsight = {
    qaItemId: source.qaItemId,
    barSignal: {
      ...output.barSignal,
      verdict: alignedVerdict,
    },
    deliveryCheck: output.deliveryCheck,
    strongRewrite: output.strongRewrite,
    rubricScore,
  };

  const calls = [
    {
      purpose: 'review.product' as const,
      params: generationParams('review.product', 'json_object'),
      ...reviewCall,
      coachInsight,
    },
  ];

  return {
    status: 'reviewed' as const,
    coachInsight,
    source,
    criteria: [...criteriaMap.values()],
    retrieval,
    draft: grounded,
    verified,
    findings: verified.flatMap<ComparisonFinding>(({ finding }) =>
      finding
        ? [{ claim: finding.claim, issueType: finding.issueType, suggestion: finding.suggestion }]
        : [],
    ),
    calls,
  };
}

export type ProductReviewResult = Awaited<ReturnType<typeof runProductReview>>;
