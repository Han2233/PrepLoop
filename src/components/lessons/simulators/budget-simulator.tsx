'use client';

import { useEffect, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import {
  budgetSimDefaults,
  evaluateBudgetSim,
  type BudgetSimDiagram,
} from '@/lib/interactive-lesson';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { useStage } from '../stage-context';

export function BudgetSimulator({ diagram }: { diagram: BudgetSimDiagram }) {
  const defaults = budgetSimDefaults(diagram);
  const [values, setValues] = useState<Record<string, number>>(defaults);
  const baseId = useId();
  const stage = useStage();
  const metrics = evaluateBudgetSim(diagram, values);
  const isDefault = diagram.controls.every((c) => values[c.id] === c.defaultValue);

  const liveSummary = [
    `模拟器「${diagram.title}」当前参数：`,
    diagram.controls
      .map((c) => `${c.label}=${values[c.id] ?? c.defaultValue}${c.unit ?? ''}`)
      .join('，'),
    '；指标：',
    metrics
      .map((m) => `${m.label}=${m.value}${m.unit ?? ''}${m.status === 'warn' ? '（预警）' : ''}`)
      .join('，'),
  ].join('');
  useEffect(() => {
    stage?.reportWidget?.(liveSummary);
    return () => stage?.reportWidget?.(null);
  }, [stage, liveSummary]);

  function updateControl(id: string, raw: number, min: number, max: number) {
    if (!Number.isFinite(raw)) return;
    const clamped = Math.min(max, Math.max(min, raw));
    setValues((prev) => ({ ...prev, [id]: clamped }));
  }

  return (
    <div className="grid min-w-0 gap-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-title font-semibold">{diagram.title}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isDefault}
          onClick={() => setValues(defaults)}
        >
          <RotateCcw aria-hidden />
          恢复默认参数
        </Button>
      </div>

      <div className="bg-muted rounded-item grid gap-3 p-3 sm:p-4">
        {diagram.controls.map((control) => {
          const inputId = `${baseId}-${control.id}`;
          const value = values[control.id] ?? control.defaultValue;
          return (
            <div key={control.id} className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={inputId} className="text-meta font-medium">
                  {control.label}
                </label>
                <span className="text-meta text-primary-soft-foreground font-semibold tabular-nums">
                  {value}
                  {control.unit ? ` ${control.unit}` : ''}
                </span>
              </div>
              <div className="flex min-w-0 items-center gap-3">
                <input
                  id={inputId}
                  type="range"
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={value}
                  aria-valuetext={`${value}${control.unit ? ' ' + control.unit : ''}`}
                  onChange={(e) =>
                    updateControl(control.id, e.target.valueAsNumber, control.min, control.max)
                  }
                  className="accent-primary focus-visible:ring-ring h-8 min-w-0 flex-1 focus-visible:ring-2"
                />
                <input
                  type="number"
                  aria-label={`输入${control.label}`}
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={value}
                  onChange={(e) =>
                    updateControl(control.id, e.target.valueAsNumber, control.min, control.max)
                  }
                  className="border-input bg-card text-body focus-visible:ring-ring w-22 rounded-lg border px-2 py-1 text-right tabular-nums focus-visible:ring-2"
                />
              </div>
            </div>
          );
        })}
      </div>

      <div
        aria-live="polite"
        aria-atomic="true"
        className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {metrics.map((metric) => {
          const warned = metric.status === 'warn';
          return (
            <div
              key={metric.id}
              className={cn(
                'rounded-item border p-3',
                warned ? 'border-status-gap bg-status-gap-soft' : 'border-border bg-card',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption text-muted-foreground wrap-anywhere">
                  {metric.label}
                </span>
                {warned ? (
                  <span className="text-caption text-status-gap inline-flex items-center gap-1 font-medium">
                    <AlertTriangle aria-hidden className="size-3.5" />
                    {metric.warnDirection === 'above' ? '偏高预警' : '偏低预警'}
                  </span>
                ) : (
                  <span className="text-caption text-status-demonstrated inline-flex items-center gap-1 font-medium">
                    <CheckCircle2 aria-hidden className="size-3.5" />
                    正常范围
                  </span>
                )}
              </div>
              <p className="text-feature mt-1 font-bold tabular-nums">
                {metric.value}
                {metric.unit ? (
                  <span className="text-meta text-muted-foreground ml-1 font-normal">
                    {metric.unit}
                  </span>
                ) : null}
              </p>
            </div>
          );
        })}
      </div>

      <p className="text-meta text-muted-foreground bg-background border-border rounded-item border px-3 py-2 leading-relaxed">
        {diagram.takeaway}
      </p>
    </div>
  );
}
