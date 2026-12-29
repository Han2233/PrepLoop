import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  ownershipLabel,
  targetLevelLabel,
  type BarSignal,
  type BarVerdict,
  type DeliveryCheck,
  type OwnershipSignal,
  type RubricScore,
  type StrongRewrite,
} from '@/lib/review-coach';
import { cn } from '@/lib/utils';
import { Card } from '../ui/card';

export const verdictMeta: Readonly<Record<BarVerdict, { label: string; tone: string }>> = {
  strong_hire: {
    label: 'Strong Hire · 强通过',
    tone: 'bg-status-retested-soft text-status-retested',
  },
  hire: {
    label: 'Hire · 可过',
    tone: 'bg-status-demonstrated-soft text-status-demonstrated',
  },
  borderline: {
    label: 'Borderline · 边缘待补',
    tone: 'bg-status-gap-soft text-status-gap',
  },
  no_hire: {
    label: 'No Hire · 明确挂点',
    tone: 'bg-status-gap-soft text-status-gap',
  },
};

const ownershipTone: Readonly<Record<OwnershipSignal, string>> = {
  clear_i: 'bg-status-demonstrated-soft text-status-demonstrated',
  mixed: 'bg-status-studied-soft text-status-studied',
  mostly_we: 'bg-status-gap-soft text-status-gap',
};

function scoreBarTone(score: number): string {
  if (score >= 88) return 'bg-status-retested';
  if (score >= 75) return 'bg-status-demonstrated';
  if (score >= 60) return 'bg-primary';
  return 'bg-status-gap';
}

export function ScoreDeltaPill({ delta }: { delta: number }) {
  if (delta > 0) {
    return (
      <span className="bg-status-demonstrated-soft text-status-demonstrated text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold tabular-nums">
        <TrendingUp aria-hidden className="size-3.5 shrink-0" />+{delta} 分
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="bg-status-gap-soft text-status-gap text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold tabular-nums">
        <TrendingDown aria-hidden className="size-3.5 shrink-0" />
        {delta} 分
      </span>
    );
  }
  return (
    <span className="bg-muted text-muted-foreground text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium tabular-nums">
      <Minus aria-hidden className="size-3.5 shrink-0" />
      与上次持平
    </span>
  );
}

export function StrongHireDiff({
  barSignal,
  deliveryCheck,
  strongRewrite,
  rubricScore,
  originalAnswer,
}: {
  barSignal: BarSignal;
  deliveryCheck: DeliveryCheck;
  strongRewrite: StrongRewrite;
  rubricScore?: RubricScore;
  originalAnswer?: string | null;
}) {
  const verdict = verdictMeta[barSignal.verdict];
  const ownershipClass = ownershipTone[deliveryCheck.ownership];
  const deltaByKey = new Map(rubricScore?.delta?.dimensionDeltas.map((d) => [d.key, d]));

  return (
    <Card
      aria-label="面试官视角教练建议"
      className="border-card-border grid min-w-0 gap-4 border p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'text-caption inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold',
              verdict.tone,
            )}
          >
            <Sparkles aria-hidden className="size-3.5 shrink-0" />
            {verdict.label}
          </span>
          {rubricScore && (
            <span
              className={cn(
                'text-caption inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold tabular-nums',
                verdict.tone,
              )}
            >
              {rubricScore.total} / 100 分
            </span>
          )}
          {rubricScore?.delta && <ScoreDeltaPill delta={rubricScore.delta.delta} />}
          <span className="bg-muted text-muted-foreground text-caption rounded-full px-2.5 py-1 font-medium">
            目标职级 · {targetLevelLabel(barSignal.targetLevel)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium',
              deliveryCheck.starComplete
                ? 'bg-status-demonstrated-soft text-status-demonstrated'
                : 'bg-status-gap-soft text-status-gap',
            )}
          >
            <CheckCircle2 aria-hidden className="size-3.5 shrink-0" />
            {deliveryCheck.starComplete ? 'STAR 完整' : 'STAR 缺环节'}
          </span>
          <span
            className={cn(
              'text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium',
              ownershipClass,
            )}
          >
            <UserCheck aria-hidden className="size-3.5 shrink-0" />
            {ownershipLabel(deliveryCheck.ownership)}
          </span>
        </div>
      </header>

      {rubricScore && (
        <section aria-label="四维评分拆解" className="grid gap-2.5">
          {rubricScore.delta && (
            <div
              role="note"
              className={cn(
                'rounded-item flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5',
                rubricScore.delta.direction === 'improved'
                  ? 'bg-status-demonstrated-soft text-status-demonstrated'
                  : rubricScore.delta.direction === 'regressed'
                    ? 'bg-status-gap-soft text-status-gap'
                    : 'bg-muted text-foreground',
              )}
            >
              <p className="text-meta min-w-0 flex-1 font-medium wrap-anywhere">
                相对上次（{rubricScore.delta.previousTotal} → {rubricScore.delta.currentTotal}{' '}
                分）：
                {rubricScore.delta.attribution}
              </p>
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            {rubricScore.dimensions.map((dim) => {
              const dimDelta = deltaByKey.get(dim.key);
              return (
                <div
                  key={dim.key}
                  className="bg-muted/60 border-border-subtle rounded-item grid gap-1.5 border px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption text-foreground font-semibold">
                      {dim.label}{' '}
                      <span className="text-muted-foreground font-normal tabular-nums">
                        ({Math.round(dim.weight * 100)}%)
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span className="text-meta text-foreground font-semibold">{dim.score}</span>
                      {dimDelta && dimDelta.delta !== 0 && (
                        <span
                          className={cn(
                            'text-caption font-medium',
                            dimDelta.delta > 0 ? 'text-status-demonstrated' : 'text-status-gap',
                          )}
                        >
                          ({dimDelta.delta > 0 ? `+${dimDelta.delta}` : dimDelta.delta})
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    aria-hidden
                    className="bg-border-subtle h-1.5 w-full overflow-hidden rounded-full"
                  >
                    <div
                      className={cn('h-full rounded-full', scoreBarTone(dim.score))}
                      style={{ width: `${dim.score}%` }}
                    />
                  </div>
                  <p className="text-caption text-muted-foreground wrap-anywhere">{dim.note}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {barSignal.rejectionRisk.trim() && (
        <div
          role="note"
          className="bg-status-gap-soft text-status-gap rounded-item flex items-start gap-2 px-3.5 py-2.5"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p className="text-meta min-w-0 flex-1 font-medium wrap-anywhere">
            拒录风险 · {barSignal.rejectionRisk}
          </p>
        </div>
      )}

      {deliveryCheck.structureTip.trim() && (
        <p className="text-meta text-muted-foreground wrap-anywhere">
          表达结构建议：{deliveryCheck.structureTip}
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <section
          aria-label="你的原回答"
          className="bg-muted rounded-item grid min-w-0 content-start gap-2 p-3.5"
        >
          <h3 className="text-caption text-muted-foreground font-semibold">你的原回答</h3>
          <p className="text-body text-foreground leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {originalAnswer?.trim() ? originalAnswer : '本题暂无原回答文本。'}
          </p>
        </section>

        <section
          aria-label="高分参考改写"
          className="bg-primary-soft/50 border-raised-border rounded-item grid min-w-0 content-start gap-2.5 border p-3.5"
        >
          <h3 className="text-caption text-primary-soft-foreground font-semibold">高分参考改写</h3>
          {strongRewrite.outline.length > 0 && (
            <ol className="text-meta text-foreground list-decimal space-y-1 pl-5 font-medium">
              {strongRewrite.outline.map((point, idx) => (
                <li key={idx} className="wrap-anywhere">
                  {point}
                </li>
              ))}
            </ol>
          )}
          <p className="text-body text-foreground leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {strongRewrite.spokenScript}
          </p>
          {strongRewrite.deltaNote && (
            <p className="border-raised-border text-caption text-primary-soft-foreground border-t pt-2 wrap-anywhere">
              关键升级点：{strongRewrite.deltaNote}
            </p>
          )}
        </section>
      </div>
    </Card>
  );
}
