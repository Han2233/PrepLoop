'use client';

import { useId, useState } from 'react';
import { ArrowDownUp, GripVertical } from 'lucide-react';
import { eventTrace, type EventOrderDiagram } from '@/lib/interactive-lesson';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

export function LessonEventOrder({ diagram }: { diagram: EventOrderDiagram }) {
  const [reversed, setReversed] = useState(false);
  const id = useId();
  const trace = eventTrace(diagram, reversed);
  const [a, b] = diagram.events;
  const labels = ['初始状态', ...(reversed ? [b.label, a.label] : [a.label, b.label])];
  return (
    <div className="grid min-w-0 gap-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-meta text-muted-foreground">拖动两个动作，或按按钮交换。</span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setReversed((value) => !value)}
        >
          <ArrowDownUp aria-hidden />
          {reversed ? '恢复原顺序' : '交换先后'}
        </Button>
      </div>
      <ol className="grid gap-2">
        {trace.map((values, i) => (
          <li
            key={i}
            draggable={i !== 0}
            onDragStart={(event) => {
              if (!i) return;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', id + '/' + i);
            }}
            onDragOver={(event) => {
              if (i) event.preventDefault();
            }}
            onDrop={(event) => {
              if (!i) return;
              event.preventDefault();
              if (event.dataTransfer.getData('text/plain') === id + '/' + (3 - i))
                setReversed((value) => !value);
            }}
            className={cn(
              'rounded-item border-border grid gap-2 border p-3',
              i ? 'bg-card cursor-grab' : 'bg-muted',
            )}
          >
            <div className="flex items-baseline gap-2">
              {i > 0 && (
                <>
                  <span className="text-caption text-muted-foreground shrink-0">
                    {i === 1 ? '先做' : '再做'}
                  </span>
                  <GripVertical
                    aria-hidden
                    className="text-subtle-foreground order-last ml-auto size-4 shrink-0 self-center"
                  />
                </>
              )}
              <span className="text-body font-semibold wrap-anywhere">{labels[i]}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2">
              {diagram.slots.map((slot, j) => (
                <div
                  key={slot.id}
                  className={cn(
                    'rounded-lg px-2 py-1',
                    i && trace[i - 1]![j] !== values[j]
                      ? 'bg-primary-soft text-primary-soft-foreground'
                      : 'bg-background',
                  )}
                >
                  <dt className="text-caption text-muted-foreground wrap-anywhere">{slot.label}</dt>
                  <dd className="text-body font-medium wrap-anywhere">{values[j]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        当前先做{labels[1]}，再做{labels[2]}。最后
        {diagram.slots.map((slot, i) => slot.label + '为' + trace[2]![i]).join('，')}。
      </p>
    </div>
  );
}
