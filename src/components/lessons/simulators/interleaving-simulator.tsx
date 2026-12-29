'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import { evaluateInterleaving, type InterleavingDiagram } from '@/lib/interactive-lesson';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { useStage } from '../stage-context';

export function InterleavingSimulator({ diagram }: { diagram: InterleavingDiagram }) {
  const [scheduleId, setScheduleId] = useState(diagram.schedules[0]!.id);
  const [stepCursor, setStepCursor] = useState(diagram.schedules[0]!.steps.length);
  const stage = useStage();

  const trace = evaluateInterleaving(diagram, scheduleId);
  const clampedCursor = Math.min(stepCursor, trace.steps.length);
  const visibleSteps = trace.steps.slice(0, clampedCursor);
  const currentState =
    clampedCursor > 0 ? trace.steps[clampedCursor - 1]!.after : trace.initialState;
  const lastChanged =
    clampedCursor > 0 ? new Set(trace.steps[clampedCursor - 1]!.changedKeys) : new Set<string>();
  const stateKeys = Object.keys(currentState);
  const activeAnomaly = visibleSteps.findLast((s) => s.anomaly)?.anomaly;
  const liveSummary = [
    `时序模拟器「${diagram.title}」顺序：${trace.schedule.label}（第 ${clampedCursor}/${trace.steps.length} 步）`,
    `当前状态：${stateKeys.map((k) => `${k}=${currentState[k]}`).join('，')}`,
    ...(activeAnomaly ? [`触发异常：${activeAnomaly}`] : []),
  ].join('；');
  useEffect(() => {
    stage?.reportWidget?.(liveSummary);
    return () => stage?.reportWidget?.(null);
  }, [stage, liveSummary]);

  function selectSchedule(nextId: string) {
    setScheduleId(nextId);
    const next = diagram.schedules.find((s) => s.id === nextId) ?? diagram.schedules[0]!;
    setStepCursor(next.steps.length);
  }

  return (
    <div className="grid min-w-0 gap-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-title font-semibold">{diagram.title}</h3>
        <div role="group" aria-label="切换执行顺序" className="flex flex-wrap items-center gap-1.5">
          {diagram.schedules.map((schedule) => {
            const active = schedule.id === trace.schedule.id;
            return (
              <Button
                key={schedule.id}
                type="button"
                size="sm"
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => selectSchedule(schedule.id)}
              >
                {schedule.label}
              </Button>
            );
          })}
        </div>
      </div>

      <p className="text-meta text-muted-foreground leading-relaxed">{trace.schedule.summary}</p>

      <div className="bg-muted rounded-item grid gap-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-caption text-muted-foreground font-medium">
            当前状态（已执行 {clampedCursor} / {trace.steps.length} 步）
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={clampedCursor === 0}
              onClick={() => setStepCursor(0)}
            >
              <RotateCcw aria-hidden />
              重置到初态
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={clampedCursor >= trace.steps.length}
              onClick={() => setStepCursor((c) => Math.min(trace.steps.length, c + 1))}
            >
              单步前进
            </Button>
          </div>
        </div>
        <dl aria-live="polite" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {stateKeys.map((key) => {
            const changed = lastChanged.has(key);
            return (
              <div
                key={key}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5',
                  changed
                    ? 'border-primary bg-primary-soft text-primary-soft-foreground'
                    : 'border-border bg-card text-foreground',
                )}
              >
                <dt className="text-caption text-muted-foreground wrap-anywhere">{key}</dt>
                <dd className="text-body font-semibold wrap-anywhere tabular-nums">
                  {currentState[key]}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      <ol className="grid gap-2" aria-label="交错步骤时间线">
        {trace.steps.map((step) => {
          const executed = step.index < clampedCursor;
          const isLatest = step.index === clampedCursor - 1;
          return (
            <li
              key={step.index}
              className={cn(
                'rounded-item border p-3 transition-opacity',
                step.anomaly && executed
                  ? 'border-status-gap bg-status-gap-soft'
                  : isLatest
                    ? 'border-primary bg-card'
                    : 'border-border bg-card',
                !executed && 'opacity-50',
              )}
            >
              <button
                type="button"
                onClick={() => setStepCursor(step.index + 1)}
                className="grid w-full gap-1.5 text-left"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-caption text-subtle-foreground tabular-nums">
                    第 {step.index + 1} 步
                  </span>
                  <span
                    className={cn(
                      'text-caption rounded-full px-2 py-0.5 font-medium',
                      step.actor === 0
                        ? 'bg-primary-soft text-primary-soft-foreground'
                        : 'bg-muted text-foreground',
                    )}
                  >
                    {step.actorLabel}
                  </span>
                  <span className="text-body font-medium wrap-anywhere">{step.action}</span>
                </div>
                {step.changedKeys.length > 0 && (
                  <div className="text-caption text-muted-foreground flex flex-wrap gap-2">
                    {step.changedKeys.map((key) => (
                      <span
                        key={key}
                        className="bg-background border-border rounded-full border px-2 py-0.5 tabular-nums"
                      >
                        {key}：{step.before[key] ?? '无'} → {step.after[key]}
                      </span>
                    ))}
                  </div>
                )}
                {step.anomaly && executed && (
                  <p className="text-meta text-status-gap flex items-start gap-1.5 font-medium">
                    <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                    <span>{step.anomaly}</span>
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      {clampedCursor === trace.steps.length && (
        <div
          role="status"
          className={cn(
            'rounded-item text-meta flex items-start gap-2 px-3 py-2',
            visibleSteps.some((s) => s.anomaly)
              ? 'bg-status-gap-soft text-status-gap'
              : 'bg-status-demonstrated-soft text-status-demonstrated',
          )}
        >
          {visibleSteps.some((s) => s.anomaly) ? (
            <>
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>该执行顺序触发了状态异常，可切换其他顺序对比差异。</span>
            </>
          ) : (
            <>
              <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>该执行顺序未触发状态异常，可切换其他交错顺序观察风险。</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
