import { z } from 'zod';
import { roleArchetypeSchema, type RoleArchetype } from './role-archetype';

export const barVerdictSchema = z.enum(['strong_hire', 'hire', 'borderline', 'no_hire']);
export type BarVerdict = z.infer<typeof barVerdictSchema>;

export const targetLevelSchema = z.enum(['intern', 'mid', 'senior']);
export type TargetLevel = z.infer<typeof targetLevelSchema>;

export const ownershipSchema = z.enum(['clear_i', 'mixed', 'mostly_we']);
export type OwnershipSignal = z.infer<typeof ownershipSchema>;

export const scoreDimensionKeySchema = z.enum(['depth', 'evidence', 'resilience', 'clarity']);
export type ScoreDimensionKey = z.infer<typeof scoreDimensionKeySchema>;

export interface ScoreDimensionSpec {
  readonly key: ScoreDimensionKey;
  readonly label: string;
  readonly weight: number;
}

export const SCORE_DIMENSION_WEIGHTS: Readonly<Record<ScoreDimensionKey, number>> = {
  depth: 0.35,
  evidence: 0.25,
  resilience: 0.2,
  clarity: 0.2,
};

const archetypeDimensionLabels: Readonly<
  Record<RoleArchetype, Readonly<Record<ScoreDimensionKey, string>>>
> = {
  engineering: {
    depth: '机制深度与准确度',
    evidence: '个人归因与证据',
    resilience: '边界兜底与权衡',
    clarity: '表达结构与清晰度',
  },
  ai_data: {
    depth: '原理与评测深度',
    evidence: '归因与实验证据',
    resilience: '失败兜底与成本权衡',
    clarity: '表达结构与清晰度',
  },
  product_ops: {
    depth: '业务拆解与指标深度',
    evidence: '个人归因与数据依据',
    resilience: '风险预案与取舍权衡',
    clarity: '表达结构与清晰度',
  },
  design_general: {
    depth: '专业判断与方法深度',
    evidence: '个人贡献与实例证据',
    resilience: '边界约束与复盘闭环',
    clarity: '表达结构与清晰度',
  },
};

export function rubricDimensionsForArchetype(
  archetype: RoleArchetype = 'engineering',
): readonly ScoreDimensionSpec[] {
  const labels = archetypeDimensionLabels[archetype];
  return (['depth', 'evidence', 'resilience', 'clarity'] as const).map((key) => ({
    key,
    label: labels[key],
    weight: SCORE_DIMENSION_WEIGHTS[key],
  }));
}

export const dimensionScoreSchema = z.object({
  key: scoreDimensionKeySchema,
  label: z.string().min(1).max(60),
  weight: z.number().positive().max(1),
  score: z.number().int().min(0).max(100),
  note: z.string().min(1).max(160),
});
export type DimensionScore = z.infer<typeof dimensionScoreSchema>;

export const dimensionDeltaSchema = z.object({
  key: scoreDimensionKeySchema,
  label: z.string().min(1).max(60),
  previous: z.number().int().min(0).max(100),
  current: z.number().int().min(0).max(100),
  delta: z.number().int().min(-100).max(100),
});
export type DimensionDelta = z.infer<typeof dimensionDeltaSchema>;

export const scoreDeltaSchema = z.object({
  previousTotal: z.number().int().min(0).max(100),
  currentTotal: z.number().int().min(0).max(100),
  delta: z.number().int().min(-100).max(100),
  direction: z.enum(['improved', 'regressed', 'unchanged']),
  dimensionDeltas: z.array(dimensionDeltaSchema),
  attribution: z.string().min(1).max(300),
});
export type ScoreDelta = z.infer<typeof scoreDeltaSchema>;

export const rubricScoreSchema = z.object({
  total: z.number().int().min(0).max(100),
  archetype: roleArchetypeSchema,
  dimensions: z.array(dimensionScoreSchema).length(4),
  delta: scoreDeltaSchema.optional(),
  calibrated: z.boolean().optional(),
});
export type RubricScore = z.infer<typeof rubricScoreSchema>;

export interface RawDimensionScores {
  depth: number;
  depthNote: string;
  evidence: number;
  evidenceNote: string;
  resilience: number;
  resilienceNote: string;
  clarity: number;
  clarityNote: string;
}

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
  rubricScore: rubricScoreSchema.optional(),
});
export type CoachInsightPayload = z.infer<typeof coachInsightPayloadSchema>;

export const questionCoachInsightSchema = z.object({
  qaItemId: z.string(),
  barSignal: barSignalSchema,
  deliveryCheck: deliveryCheckSchema,
  strongRewrite: strongRewriteSchema,
  rubricScore: rubricScoreSchema.optional(),
});
export type QuestionCoachInsight = z.infer<typeof questionCoachInsightSchema>;

export const reviewCoachSummarySchema = z.object({
  overallVerdict: barVerdictSchema,
  overallScore: z.number().int().min(0).max(100).optional(),
  overallDelta: z.number().int().min(-100).max(100).optional(),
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

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Deterministically computes a 0-100 weighted score from the 4 rubric dimensions. */
export function computeWeightedScore(
  dimensions: readonly Pick<DimensionScore, 'weight' | 'score'>[],
): number {
  const totalWeight = dimensions.reduce((sum, d) => sum + d.weight, 0);
  if (totalWeight <= 0) return 0;
  const weighted = dimensions.reduce((sum, d) => sum + clampScore(d.score) * d.weight, 0);
  return clampScore(weighted / totalWeight);
}

/** Maps a 0-100 rubric score to its canonical hiring-bar verdict band. */
export function verdictForScore(score: number): BarVerdict {
  const s = clampScore(score);
  if (s >= 88) return 'strong_hire';
  if (s >= 75) return 'hire';
  if (s >= 60) return 'borderline';
  return 'no_hire';
}

/**
 * Keeps numeric rubric scores, verified blocking gaps, and hiring-bar verdicts strictly
 * synchronized so a review never exhibits score/verdict split-brain.
 */
export function alignVerdictWithScore(score: number, blockingGapCount: number): BarVerdict {
  const band = verdictForScore(score);
  if (blockingGapCount > 0 && band === 'strong_hire') return 'hire';
  return band;
}

/** Computes a deterministic score delta and per-dimension deltas between two attempts. */
export function computeScoreDelta(
  previous: Pick<RubricScore, 'total' | 'dimensions'>,
  current: Pick<RubricScore, 'total' | 'dimensions'>,
  attribution?: string | null,
): ScoreDelta {
  const prevTotal = clampScore(previous.total);
  const currTotal = clampScore(current.total);
  const delta = currTotal - prevTotal;
  const direction: ScoreDelta['direction'] =
    delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'unchanged';

  const prevByKey = new Map(previous.dimensions.map((d) => [d.key, d]));
  const dimensionDeltas: DimensionDelta[] = current.dimensions.map((dim) => {
    const prev = prevByKey.get(dim.key);
    const prevScore = prev ? clampScore(prev.score) : prevTotal;
    const currScore = clampScore(dim.score);
    return {
      key: dim.key,
      label: dim.label,
      previous: prevScore,
      current: currScore,
      delta: currScore - prevScore,
    };
  });

  const cleanAttr = attribution?.trim();
  const fallbackAttribution =
    direction === 'improved'
      ? `综合得分提升 ${delta} 分，关键机制与边界闭环较上次更完整。`
      : direction === 'regressed'
        ? `综合得分下降 ${Math.abs(delta)} 分，本次回答遗漏或弱化了上次已覆盖的关键依据。`
        : '综合得分与上次持平，核心缺口仍需针对性补齐。';

  return {
    previousTotal: prevTotal,
    currentTotal: currTotal,
    delta,
    direction,
    dimensionDeltas,
    attribution: (cleanAttr || fallbackAttribution).slice(0, 300),
  };
}

/**
 * Builds a deterministic, calibrated RubricScore from 4 raw model dimension scores.
 * When a prior attempt on the same question/skill exists, applies a narrow directional
 * consistency guardrail if random score jitter directly contradicts verified gap reduction
 * or regression, then computes programmatic delta and per-dimension deltas.
 */
export function buildRubricScore(
  archetype: RoleArchetype,
  raw: RawDimensionScores,
  options?: {
    blockingGapCount?: number;
    prior?: {
      score: RubricScore;
      gapCount: number;
      attribution?: string | null;
    };
  },
): RubricScore {
  const specs = rubricDimensionsForArchetype(archetype);
  const noteFor: Record<ScoreDimensionKey, string> = {
    depth: raw.depthNote,
    evidence: raw.evidenceNote,
    resilience: raw.resilienceNote,
    clarity: raw.clarityNote,
  };
  const scoreFor: Record<ScoreDimensionKey, number> = {
    depth: clampScore(raw.depth),
    evidence: clampScore(raw.evidence),
    resilience: clampScore(raw.resilience),
    clarity: clampScore(raw.clarity),
  };

  const dimensions: DimensionScore[] = specs.map((spec) => ({
    key: spec.key,
    label: spec.label,
    weight: spec.weight,
    score: scoreFor[spec.key],
    note: noteFor[spec.key].trim().slice(0, 160) || '已按岗位标准评估。',
  }));

  let total = computeWeightedScore(dimensions);
  let calibrated = false;
  const blockingGaps = options?.blockingGapCount ?? 0;

  // Keep total coherent if verified blocking gaps prevent strong_hire (>=88).
  if (blockingGaps > 0 && total >= 88) {
    total = 86;
    calibrated = true;
  }

  const prior = options?.prior;
  if (prior) {
    const gapDelta = prior.gapCount - blockingGaps; // >0 means candidate closed gaps
    if (gapDelta > 0 && total <= prior.score.total) {
      const bump = Math.max(3, Math.min(8, gapDelta * 4));
      const ceiling = blockingGaps > 0 ? 87 : 96;
      total = Math.min(ceiling, prior.score.total + bump);
      calibrated = true;
    } else if (gapDelta < 0 && total >= prior.score.total) {
      const penalty = Math.max(3, Math.min(8, Math.abs(gapDelta) * 4));
      total = Math.max(35, prior.score.total - penalty);
      calibrated = true;
    }
  }

  const base: RubricScore = {
    total,
    archetype,
    dimensions,
    ...(calibrated ? { calibrated: true } : {}),
  };

  if (prior) {
    return {
      ...base,
      delta: computeScoreDelta(prior.score, base, prior.attribution),
    };
  }
  return base;
}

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

  const scored = ordered
    .map((item) => item.rubricScore?.total)
    .filter((value): value is number => typeof value === 'number');
  const overallScore = scored.length
    ? clampScore(scored.reduce((sum, s) => sum + s, 0) / scored.length)
    : undefined;

  const deltas = ordered
    .map((item) => item.rubricScore?.delta?.delta)
    .filter((value): value is number => typeof value === 'number');
  const overallDelta = deltas.length
    ? Math.round(deltas.reduce((sum, d) => sum + d, 0) / deltas.length)
    : undefined;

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
    ...(overallScore !== undefined ? { overallScore } : {}),
    ...(overallDelta !== undefined ? { overallDelta } : {}),
    topRejectionRisks: distinctNonEmpty(fallbackRisks, 3),
    topStrengths: distinctNonEmpty(strengthCandidates, 3),
    byQuestion,
  };
}
