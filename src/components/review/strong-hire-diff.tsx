import { AlertTriangle, CheckCircle2, Sparkles, UserCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '../ui/card';

export type BarVerdict = 'strong_hire' | 'hire' | 'lean_no' | 'no_hire';
export type OwnershipLevel = 'strong' | 'mixed' | 'weak';

export interface BarSignal {
  verdict: BarVerdict;
  targetLevel: string;
  rejectionRisk?: string | null;
}

export interface DeliveryCheck {
  starComplete: boolean;
  ownership: OwnershipLevel;
  structureTip?: string | null;
}

export interface StrongRewrite {
  outline: readonly string[];
  spokenScript: string;
  deltaNote?: string | null;
}

export interface CoachQuestionEntry {
  barSignal: BarSignal;
  deliveryCheck: DeliveryCheck;
  strongRewrite: StrongRewrite;
}

export interface CoachSummary {
  overallVerdict: BarVerdict;
  topRejectionRisks: readonly string[];
  topStrengths: readonly string[];
  byQuestion: Readonly<Record<string, CoachQuestionEntry>>;
}

export const verdictMeta: Record<BarVerdict, { label: string; tone: string }> = {
  strong_hire: {
    label: 'Strong Hire · 远超录用线',
    tone: 'bg-status-retested-soft text-status-retested',
  },
  hire: {
    label: 'Hire · 达到录用线',
    tone: 'bg-status-demonstrated-soft text-status-demonstrated',
  },
  lean_no: {
    label: 'Lean No · 暂未达线',
    tone: 'bg-status-gap-soft text-status-gap',
  },
  no_hire: {
    label: 'No Hire · 存在拒录风险',
    tone: 'bg-status-gap-soft text-status-gap',
  },
};

const ownershipMeta: Record<OwnershipLevel, { label: string; tone: string }> = {
  strong: {
    label: '主导度强',
    tone: 'bg-status-demonstrated-soft text-status-demonstrated',
  },
  mixed: {
    label: '主导度一般',
    tone: 'bg-status-studied-soft text-status-studied',
  },
  weak: {
    label: '偏执行配合',
    tone: 'bg-status-gap-soft text-status-gap',
  },
};

export function StrongHireDiff({
  barSignal,
  deliveryCheck,
  strongRewrite,
  originalAnswer,
}: {
  barSignal: BarSignal;
  deliveryCheck: DeliveryCheck;
  strongRewrite: StrongRewrite;
  originalAnswer?: string | null;
}) {
  const verdict = verdictMeta[barSignal.verdict];
  const ownership = ownershipMeta[deliveryCheck.ownership];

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
          {barSignal.targetLevel && (
            <span className="bg-muted text-muted-foreground text-caption rounded-full px-2.5 py-1 font-medium">
              目标职级 · {barSignal.targetLevel}
            </span>
          )}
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
              ownership.tone,
            )}
          >
            <UserCheck aria-hidden className="size-3.5 shrink-0" />
            {ownership.label}
          </span>
        </div>
      </header>

      {barSignal.rejectionRisk && (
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

      {deliveryCheck.structureTip && (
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
