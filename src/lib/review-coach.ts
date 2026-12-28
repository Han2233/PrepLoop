import { z } from 'zod';

export const barVerdictSchema = z.enum(['strong_hire', 'hire', 'borderline', 'no_hire']);
export type BarVerdict = z.infer<typeof barVerdictSchema>;

export const targetLevelSchema = z.enum(['intern', 'mid', 'senior']);
export type TargetLevel = z.infer<typeof targetLevelSchema>;

export const ownershipSchema = z.enum(['clear_i', 'mixed', 'mostly_we']);
export type OwnershipSignal = z.infer<typeof ownershipSchema>;

export const barSignalSchema = z.object({
  verdict: barVerdictSchema,
  targetLevel: targetLevelSchema,
  rejectionRisk: z.string().min(1).max(200),
});
export type BarSignal = z.infer<typeof barSignalSchema>;

export const deliveryCheckSchema = z.object({
  starComplete: z.boolean(),
  ownership: ownershipSchema,
  structureTip: z.string().min(1).max(200),
});
export type DeliveryCheck = z.infer<typeof deliveryCheckSchema>;

export const strongRewriteSchema = z.object({
  outline: z.array(z.string().min(1)).min(2).max(5),
  spokenScript: z.string().min(1).max(1200),
  deltaNote: z.string().min(1).max(240),
});
export type StrongRewrite = z.infer<typeof strongRewriteSchema>;

export const coachInsightPayloadSchema = z.object({
  barSignal: barSignalSchema,
  deliveryCheck: deliveryCheckSchema,
  strongRewrite: strongRewriteSchema,
});
export type CoachInsightPayload = z.infer<typeof coachInsightPayloadSchema>;

export const questionCoachInsightSchema = z.object({
  qaItemId: z.string(),
  barSignal: barSignalSchema,
  deliveryCheck: deliveryCheckSchema,
  strongRewrite: strongRewriteSchema,
});
export type QuestionCoachInsight = z.infer<typeof questionCoachInsightSchema>;

export const reviewCoachSummarySchema = z.object({
  overallVerdict: barVerdictSchema,
  topRejectionRisks: z.array(z.string()).max(3),
  topStrengths: z.array(z.string()).max(3),
  byQuestion: z.record(z.string(), questionCoachInsightSchema),
});
export type ReviewCoachSummary = z.infer<typeof reviewCoachSummarySchema>;

export const barVerdictLabels: Readonly<Record<BarVerdict, string>> = {
  strong_hire: '强通过',
  hire: '可过',
  borderline: '边缘待补',
  no_hire: '明确挂点',
};

export const targetLevelLabels: Readonly<Record<TargetLevel, string>> = {
  intern: '实习/校招',
  mid: '初中级',
  senior: '资深/专家',
};

export const ownershipLabels: Readonly<Record<OwnershipSignal, string>> = {
  clear_i: '个人主导清晰',
  mixed: '团队与个人混杂',
  mostly_we: '过度使用「我们」',
};

export function barVerdictLabel(verdict: BarVerdict): string {
  return barVerdictLabels[verdict];
}

export function targetLevelLabel(level: TargetLevel): string {
  return targetLevelLabels[level];
}

export function ownershipLabel(ownership: OwnershipSignal): string {
  return ownershipLabels[ownership];
}

const verdictRank: Readonly<Record<BarVerdict, number>> = {
  no_hire: 0,
  borderline: 1,
  hire: 2,
  strong_hire: 3,
};

function distinctNonEmpty(items: readonly string[], limit: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= limit) break;
  }
  return result;
}

/** Safely parses a persisted or legacy ReviewCoachSummary payload; returns null on legacy/missing data. */
export function parseReviewCoachSummary(raw: unknown): ReviewCoachSummary | null {
  if (raw === null || raw === undefined) return null;
  const parsed = reviewCoachSummarySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Aggregates per-question hiring coach insights into a review-level summary.
 * Returns null when no question has a coach insight (e.g. legacy v1.0.0 reviews).
 */
export function aggregateReviewCoachSummary(
  insights: readonly QuestionCoachInsight[],
  demonstratedClaims: readonly string[] = [],
): ReviewCoachSummary | null {
  if (!insights.length) return null;

  const byQuestion: Record<string, QuestionCoachInsight> = {};
  for (const insight of insights) {
    byQuestion[insight.qaItemId] = insight;
  }

  const ordered = Object.values(byQuestion);
  const verdicts = ordered.map((item) => item.barSignal.verdict);
  const overallVerdict: BarVerdict = verdicts.includes('no_hire')
    ? 'no_hire'
    : verdicts.includes('borderline')
      ? 'borderline'
      : verdicts.every((v) => v === 'strong_hire')
        ? 'strong_hire'
        : 'hire';

  const riskCandidates = [...ordered]
    .sort((a, b) => verdictRank[a.barSignal.verdict] - verdictRank[b.barSignal.verdict])
    .filter(
      (item) => item.barSignal.verdict === 'no_hire' || item.barSignal.verdict === 'borderline',
    )
    .map((item) => item.barSignal.rejectionRisk);

  const fallbackRisks = riskCandidates.length
    ? riskCandidates
    : ordered.map((item) => item.barSignal.rejectionRisk);

  const strengthCandidates = [
    ...demonstratedClaims,
    ...ordered
      .filter(
        (item) => item.barSignal.verdict === 'strong_hire' || item.barSignal.verdict === 'hire',
      )
      .map((item) => item.strongRewrite.deltaNote),
  ];

  return {
    overallVerdict,
    topRejectionRisks: distinctNonEmpty(fallbackRisks, 3),
    topStrengths: distinctNonEmpty(strengthCandidates, 3),
    byQuestion,
  };
}
