'use client';

import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { capacityMaximum, capacityTrace, type CapacityDiagram } from '@/lib/interactive-lesson';
import { Button } from '../ui/button';
import { LessonChart } from './lesson-chart';

export function LessonCapacity({ diagram }: { diagram: CapacityDiagram }) {
  const [input, setInput] = useState(String(diagram.capacity));
  const id = useId();
  const maximum = capacityMaximum(diagram);
  const capacity = input === '' ? diagram.capacity : Number(input);
  const trace = capacityTrace(diagram, capacity);
  const reference = diagram.referenceCapacity ?? diagram.capacity;
  const baseline = capacityTrace(diagram, reference);
  const totalServed = trace.reduce((sum, row) => sum + row.served, 0);
  const totalRejected = trace.reduce((sum, row) => sum + row.rejected, 0);
  const finalWaiting = trace[trace.length - 1]!.waiting;
  const series = [
    {
      name: (capacity === reference ? '当前容量 ' : '对照容量 ') + reference,
      values: [0, ...baseline.map((row) => row.waiting)],
    },
  ];
  if (capacity !== reference)
    series.push({ name: '当前容量 ' + capacity, values: [0, ...trace.map((row) => row.waiting)] });
  return (
    <div className="grid min-w-0 gap-2">
      <div className="bg-muted grid gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-title font-semibold" htmlFor={id}>
            每期处理上限
          </label>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={input === String(diagram.capacity)}
            onClick={() => setInput(String(diagram.capacity))}
          >
            <RotateCcw aria-hidden />
            恢复初始容量
          </Button>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <input
            id={id}
            type="range"
            min={0}
            max={maximum}
            step={1}
            value={capacity}
            aria-valuetext={capacity + ' ' + diagram.unit + ' / ' + diagram.period}
            className="accent-primary focus-visible:ring-ring h-8 min-w-0 flex-1 focus-visible:ring-2"
            onChange={(e) => setInput(e.target.value)}
          />
          <input
            type="number"
            inputMode="numeric"
            aria-label="输入每期处理上限"
            min={0}
            max={maximum}
            step={1}
            value={input}
            placeholder={String(diagram.capacity)}
            onChange={(e) => {
              const value = e.target.valueAsNumber;
              setInput(
                Number.isFinite(value)
                  ? String(Math.min(maximum, Math.max(0, Math.trunc(value))))
                  : '',
              );
            }}
            onBlur={() => setInput(String(capacity))}
            className="border-input bg-card text-body focus-visible:ring-ring w-20 rounded-lg border px-2 py-1 text-right tabular-nums focus-visible:ring-2"
          />
        </div>
        <p className="text-meta text-muted-foreground">
          每次调节都从空队列重新算。时间按「{diagram.period}」分段，按到达顺序处理。等候上限为{' '}
          {diagram.queueLimit} {diagram.unit}，期末超出的当期拒收。
        </p>
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="text-meta grid grid-cols-3 gap-2 px-4 pt-2"
      >
        {[
          ['累计完成', totalServed],
          ['最后仍在等', finalWaiting],
          ['累计拒收', totalRejected],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <span className="text-muted-foreground block">{label}</span>
            <strong className="text-title tabular-nums">{value}</strong>
          </div>
        ))}
      </div>
      <LessonChart
        diagram={{
          kind: 'chart',
          chartType: 'line',
          xLabel: '经过时间（' + diagram.period + '）',
          yLabel: '期末等待',
          unit: diagram.unit,
          categories: ['0', ...diagram.arrivals.map((_, i) => String(i + 1))],
          series,
          caption: diagram.caption,
        }}
        dataTable={
          <table className="text-meta w-full border-collapse text-right tabular-nums">
            <caption className="sr-only">当前容量下每期的工作量（{diagram.unit}）</caption>
            <thead>
              <tr>
                {[
                  '期次',
                  '新到',
                  '完成',
                  '期末等待',
                  '拒收',
                  ...(capacity !== reference ? ['对照等待'] : []),
                ].map((label) => (
                  <th key={label} scope="col" className="border-border border-b px-2 py-1">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trace.map((row, i) => (
                <tr key={i}>
                  <th scope="row" className="border-border-subtle border-b px-2 py-1">
                    {i + 1}
                  </th>
                  {[
                    diagram.arrivals[i],
                    row.served,
                    row.waiting,
                    row.rejected,
                    ...(capacity !== reference ? [baseline[i]!.waiting] : []),
                  ].map((value, j) => (
                    <td key={j} className="border-border-subtle border-b px-2 py-1">
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        }
      />
    </div>
  );
}
