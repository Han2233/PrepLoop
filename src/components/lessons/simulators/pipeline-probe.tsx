'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { evaluatePipelineProbeGuess, type PipelineProbeDiagram } from '@/lib/interactive-lesson';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { useStage } from '../stage-context';

const hopStatusCopy = {
  ok: { label: '正常通过', tone: 'bg-status-demonstrated-soft text-status-demonstrated' },
  mutated: { label: '结果异常偏移', tone: 'bg-status-gap-soft text-status-gap' },
  dropped: { label: '中途流失/丢弃', tone: 'bg-status-gap-soft text-status-gap' },
  timeout: { label: '等待超时', tone: 'bg-status-gap-soft text-status-gap' },
} as const;

export function PipelineProbe({ diagram }: { diagram: PipelineProbeDiagram }) {
  const [scenarioId, setScenarioId] = useState(diagram.scenarios[0]!.id);
  const [inspectedStageId, setInspectedStageId] = useState<string | null>(
    diagram.stages[0]?.id ?? null,
  );
  const [guessedStageId, setGuessedStageId] = useState<string | null>(null);
  const stage = useStage();

  const scenario = diagram.scenarios.find((s) => s.id === scenarioId) ?? diagram.scenarios[0]!;
  const hopMap = new Map(scenario.hops.map((h) => [h.stageId, h]));
  const activeStage = diagram.stages.find((s) => s.id === inspectedStageId) ?? diagram.stages[0]!;
  const activeHop = hopMap.get(activeStage.id);
  const evaluation = guessedStageId ? evaluatePipelineProbeGuess(scenario, guessedStageId) : null;
  const liveSummary = [
    `排障探针「${diagram.title}」场景：${scenario.label}（现象：${scenario.symptom}）`,
    `当前查看环节：${activeStage.label}`,
    ...(activeHop ? [`输入：${activeHop.input} → 输出：${activeHop.output}`] : []),
    ...(evaluation ? [`用户已定位：${evaluation.correct ? '准确' : '偏差'}`] : []),
  ].join('；');
  useEffect(() => {
    stage?.reportWidget?.(liveSummary);
    return () => stage?.reportWidget?.(null);
  }, [stage, liveSummary]);

  function switchScenario(nextId: string) {
    setScenarioId(nextId);
    setGuessedStageId(null);
    setInspectedStageId(diagram.stages[0]?.id ?? null);
  }

  return (
    <div className="grid min-w-0 gap-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-title font-semibold">{diagram.title}</h3>
        {diagram.scenarios.length > 1 && (
          <div
            role="group"
            aria-label="切换异常场景"
            className="flex flex-wrap items-center gap-1.5"
          >
            {diagram.scenarios.map((item) => {
              const selected = item.id === scenario.id;
              return (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={selected ? 'primary' : 'secondary'}
                  aria-pressed={selected}
                  onClick={() => switchScenario(item.id)}
                >
                  {item.label}
                </Button>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-muted rounded-item grid gap-1 p-3">
        <span className="text-caption text-muted-foreground font-medium">
          观察到的现象 · {scenario.label}
        </span>
        <p className="text-body leading-relaxed font-medium">{scenario.symptom}</p>
      </div>

      <div className="grid gap-2">
        <p className="text-caption text-muted-foreground">
          点击任意环节查看输入与输出，再定位你认为出问题的环节。
        </p>
        <ol className="flex flex-wrap items-stretch gap-2" aria-label="链路环节">
          {diagram.stages.map((stage, idx) => {
            const hop = hopMap.get(stage.id);
            const selected = stage.id === activeStage.id;
            const isCulpritRevealed = Boolean(evaluation && stage.id === scenario.culpritStageId);
            const isWrongGuess = Boolean(
              evaluation && !evaluation.correct && stage.id === guessedStageId,
            );
            return (
              <li key={stage.id} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setInspectedStageId(stage.id)}
                  className={cn(
                    'rounded-item border px-3 py-2 text-left transition-colors',
                    isCulpritRevealed
                      ? 'border-status-gap bg-status-gap-soft'
                      : isWrongGuess
                        ? 'border-error-foreground bg-card'
                        : selected
                          ? 'border-primary bg-primary-soft'
                          : 'border-border bg-card hover:bg-muted/60',
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-caption text-subtle-foreground tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="text-meta font-semibold">{stage.label}</span>
                  </div>
                  <span className="text-caption text-muted-foreground mt-0.5 block">
                    {stage.role}
                  </span>
                  {evaluation && hop && (
                    <span
                      className={cn(
                        'text-caption mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                        hopStatusCopy[hop.status].tone,
                      )}
                    >
                      {hop.status === 'ok' ? (
                        <CheckCircle2 aria-hidden className="size-3" />
                      ) : hop.status === 'timeout' ? (
                        <Clock aria-hidden className="size-3" />
                      ) : (
                        <AlertTriangle aria-hidden className="size-3" />
                      )}
                      {hopStatusCopy[hop.status].label}
                    </span>
                  )}
                </button>
                {idx < diagram.stages.length - 1 && (
                  <ArrowRight aria-hidden className="text-subtle-foreground size-4 shrink-0" />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="border-border bg-card rounded-item grid gap-3 border p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-meta font-semibold">{activeStage.label}</p>
            <p className="text-caption text-muted-foreground">{activeStage.role}</p>
          </div>
          {!evaluation ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setGuessedStageId(activeStage.id)}
            >
              <HelpCircle aria-hidden />
              定位为问题环节
            </Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => setGuessedStageId(null)}>
              <RotateCcw aria-hidden />
              重新判断
            </Button>
          )}
        </div>

        {activeHop ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <div className="bg-background border-border rounded-lg border p-2.5">
              <dt className="text-caption text-muted-foreground">进入本环节</dt>
              <dd className="text-meta mt-0.5 leading-relaxed wrap-anywhere">{activeHop.input}</dd>
            </div>
            <div className="bg-background border-border rounded-lg border p-2.5">
              <dt className="text-caption text-muted-foreground">离开本环节</dt>
              <dd className="text-meta mt-0.5 leading-relaxed wrap-anywhere">{activeHop.output}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-meta text-muted-foreground">该场景未经过此环节。</p>
        )}
      </div>

      {evaluation && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'rounded-item border p-3 sm:p-4',
            evaluation.correct
              ? 'border-status-demonstrated bg-status-demonstrated-soft text-status-demonstrated'
              : 'border-status-gap bg-status-gap-soft text-status-gap',
          )}
        >
          <p className="text-meta flex items-center gap-1.5 font-semibold">
            {evaluation.correct ? (
              <>
                <CheckCircle2 aria-hidden className="size-4 shrink-0" />
                定位准确：问题确实出在「
                {diagram.stages.find((s) => s.id === evaluation.culpritStageId)?.label}」
              </>
            ) : (
              <>
                <XCircle aria-hidden className="size-4 shrink-0" />
                再对照输入输出看看：真正出问题的环节是「
                {diagram.stages.find((s) => s.id === evaluation.culpritStageId)?.label}」
              </>
            )}
          </p>
          <p className="text-body text-foreground mt-1.5 leading-relaxed">{evaluation.diagnosis}</p>
        </div>
      )}
    </div>
  );
}
