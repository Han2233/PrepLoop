import { describe, expect, it } from 'vitest';
import {
  aggregateReviewCoachSummary,
  alignVerdictWithScore,
  barVerdictLabel,
  barVerdictLabels,
  buildRubricScore,
  computeScoreDelta,
  computeWeightedScore,
  ownershipLabel,
  ownershipLabels,
  parseReviewCoachSummary,
  questionCoachInsightSchema,
  reviewCoachSummarySchema,
  rubricDimensionsForArchetype,
  targetLevelLabel,
  targetLevelLabels,
  verdictForScore,
  type QuestionCoachInsight,
} from './review-coach';

const sampleInsight = (
  qaItemId: string,
  verdict: QuestionCoachInsight['barSignal']['verdict'],
  rejectionRisk: string,
): QuestionCoachInsight => ({
  qaItemId,
  barSignal: {
    verdict,
    targetLevel: 'mid',
    rejectionRisk,
  },
  deliveryCheck: {
    starComplete: verdict === 'strong_hire' || verdict === 'hire',
    ownership: verdict === 'no_hire' ? 'mostly_we' : 'clear_i',
    structureTip: '先给核心结论，再补充个人主导的取舍依据与量化结果。',
  },
  strongRewrite: {
    outline: ['明确问题目标与约束边界', '说明个人负责的关键方案与权衡', '给出可验证的上线结果'],
    spokenScript:
      '在这个项目里，我先明确了核心目标与约束条件，对比了两种方案的投入产出后选择了更稳妥的落地路径，最终把关键指标稳定提升并建立了复盘监控。',
    deltaNote: '把模糊的团队描述改写为个人决策与可核对的指标闭环。',
  },
});

describe('review-coach schemas and label helpers', () => {
  it('provides exact Chinese labels for verdicts, target levels, and ownership', () => {
    expect(barVerdictLabels).toEqual({
      strong_hire: '强通过',
      hire: '可过',
      borderline: '边缘待补',
      no_hire: '明确挂点',
    });
    expect(barVerdictLabel('strong_hire')).toBe('强通过');
    expect(barVerdictLabel('no_hire')).toBe('明确挂点');

    expect(targetLevelLabels).toEqual({
      intern: '实习/校招',
      mid: '初中级',
      senior: '资深/专家',
    });
    expect(targetLevelLabel('intern')).toBe('实习/校招');
    expect(targetLevelLabel('senior')).toBe('资深/专家');

    expect(ownershipLabels).toEqual({
      clear_i: '个人主导清晰',
      mixed: '团队与个人混杂',
      mostly_we: '过度使用「我们」',
    });
    expect(ownershipLabel('mostly_we')).toBe('过度使用「我们」');
  });

  it('validates questionCoachInsight and rejects out-of-bounds payloads', () => {
    const valid = sampleInsight('qa-1', 'hire', '边界场景的降级预案讲得偏简略');
    expect(questionCoachInsightSchema.parse(valid)).toEqual(valid);

    expect(
      questionCoachInsightSchema.safeParse({
        ...valid,
        strongRewrite: { ...valid.strongRewrite, outline: ['只有一条'] },
      }).success,
    ).toBe(false);

    expect(
      questionCoachInsightSchema.safeParse({
        ...valid,
        barSignal: { ...valid.barSignal, rejectionRisk: '' },
      }).success,
    ).toBe(false);
  });

  it('safely returns null when parsing legacy or malformed coach summaries', () => {
    expect(parseReviewCoachSummary(null)).toBeNull();
    expect(parseReviewCoachSummary(undefined)).toBeNull();
    expect(parseReviewCoachSummary({})).toBeNull();
    expect(parseReviewCoachSummary({ overallVerdict: 'unknown' })).toBeNull();
  });

  it('aggregates per-question insights with worst-case hiring bar calibration and deduplication', () => {
    expect(aggregateReviewCoachSummary([])).toBeNull();

    const q1 = sampleInsight('qa-1', 'hire', '次要风险');
    const q2 = sampleInsight('qa-2', 'borderline', '缺少异常场景下的取舍依据');
    const q3 = sampleInsight('qa-3', 'no_hire', '全程使用「我们」，未说清本人负责的决策');
    const q4 = sampleInsight('qa-4', 'borderline', '缺少异常场景下的取舍依据');

    const summary = aggregateReviewCoachSummary(
      [q1, q2, q3, q4],
      ['能清晰拆解核心目标并给出对照实验思路'],
    );
    expect(summary).not.toBeNull();
    expect(reviewCoachSummarySchema.parse(summary)).toEqual(summary);
    expect(summary?.overallVerdict).toBe('no_hire');
    expect(summary?.topRejectionRisks).toEqual([
      '全程使用「我们」，未说清本人负责的决策',
      '缺少异常场景下的取舍依据',
    ]);
    expect(summary?.topStrengths).toEqual([
      '能清晰拆解核心目标并给出对照实验思路',
      '把模糊的团队描述改写为个人决策与可核对的指标闭环。',
    ]);
    expect(Object.keys(summary?.byQuestion ?? {})).toEqual(['qa-1', 'qa-2', 'qa-3', 'qa-4']);

    const strongOnly = aggregateReviewCoachSummary([
      sampleInsight('qa-a', 'strong_hire', '无明显挂点'),
      sampleInsight('qa-b', 'strong_hire', '无明显挂点'),
    ]);
    expect(strongOnly?.overallVerdict).toBe('strong_hire');
    expect(strongOnly?.topRejectionRisks).toEqual(['无明显挂点']);
  });

  it('computes 4-dimension weighted scores, archetype labels, and aligned verdict bands', () => {
    expect(rubricDimensionsForArchetype('engineering').map((d) => d.label)).toEqual([
      '机制深度与准确度',
      '个人归因与证据',
      '边界兜底与权衡',
      '表达结构与清晰度',
    ]);
    expect(rubricDimensionsForArchetype('product_ops')[0]?.label).toBe('业务拆解与指标深度');

    expect(
      computeWeightedScore([
        { weight: 0.35, score: 80 },
        { weight: 0.25, score: 70 },
        { weight: 0.2, score: 60 },
        { weight: 0.2, score: 90 },
      ]),
    ).toBe(76);

    expect(verdictForScore(59)).toBe('no_hire');
    expect(verdictForScore(60)).toBe('borderline');
    expect(verdictForScore(75)).toBe('hire');
    expect(verdictForScore(88)).toBe('strong_hire');

    // Blocking gaps prevent strong_hire even if raw average is >= 88.
    expect(alignVerdictWithScore(90, 1)).toBe('hire');
    expect(alignVerdictWithScore(90, 0)).toBe('strong_hire');
  });

  it('computes retake deltas and calibrates against random score inversions', () => {
    const first = buildRubricScore(
      'engineering',
      {
        depth: 64,
        depthNote: '主路径正确但缺边界',
        evidence: 66,
        evidenceNote: '个人边界偏模糊',
        resilience: 56,
        resilienceNote: '缺失败重试',
        clarity: 70,
        clarityNote: '表达通顺',
      },
      { blockingGapCount: 3 },
    );
    expect(first.total).toBe(64);
    expect(first.delta).toBeUndefined();

    // Normal improvement without calibration needed
    const retakeImproved = buildRubricScore(
      'engineering',
      {
        depth: 84,
        depthNote: '边界清晰',
        evidence: 82,
        evidenceNote: '分工明确',
        resilience: 78,
        resilienceNote: '有重试告警',
        clarity: 85,
        clarityNote: '结构完整',
      },
      {
        blockingGapCount: 1,
        prior: { score: first, gapCount: 3, attribution: '补齐了跨节点失效与删除重试闭环。' },
      },
    );
    expect(retakeImproved.total).toBe(83);
    expect(retakeImproved.calibrated).toBeUndefined();
    expect(retakeImproved.delta).toMatchObject({
      previousTotal: 64,
      currentTotal: 83,
      delta: 19,
      direction: 'improved',
      attribution: '补齐了跨节点失效与删除重试闭环。',
    });

    // Guardrail: candidate closed 2 gaps (3 -> 1) yet raw jitter gave 63 (< 64)
    const calibratedUp = buildRubricScore(
      'engineering',
      {
        depth: 63,
        depthNote: '略有提升',
        evidence: 63,
        evidenceNote: '略有提升',
        resilience: 63,
        resilienceNote: '略有提升',
        clarity: 63,
        clarityNote: '略有提升',
      },
      { blockingGapCount: 1, prior: { score: first, gapCount: 3 } },
    );
    expect(calibratedUp.calibrated).toBe(true);
    expect(calibratedUp.total).toBeGreaterThan(first.total);
    expect(calibratedUp.delta?.direction).toBe('improved');

    // Guardrail: candidate introduced more gaps (1 -> 3) yet raw jitter inflated score
    const calibratedDown = buildRubricScore(
      'engineering',
      {
        depth: 85,
        depthNote: '高估',
        evidence: 85,
        evidenceNote: '高估',
        resilience: 85,
        resilienceNote: '高估',
        clarity: 85,
        clarityNote: '高估',
      },
      { blockingGapCount: 3, prior: { score: retakeImproved, gapCount: 1 } },
    );
    expect(calibratedDown.calibrated).toBe(true);
    expect(calibratedDown.total).toBeLessThan(retakeImproved.total);
    expect(calibratedDown.delta?.direction).toBe('regressed');

    // Aggregation includes overallScore and overallDelta
    const aggregated = aggregateReviewCoachSummary([
      { ...sampleInsight('qa-r', 'hire', '无明显挂点'), rubricScore: retakeImproved },
    ]);
    expect(aggregated?.overallScore).toBe(83);
    expect(aggregated?.overallDelta).toBe(19);
    expect(computeScoreDelta(first, retakeImproved).dimensionDeltas).toHaveLength(4);
  });
});
