import {
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  ArrowDownRight,
  CheckCheck,
  CircleHelp,
  ListChecks,
  PenLine,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { feedbackGroup, questionName, type ReportQuestion } from '@/lib/review-detail';
import { Card } from '../ui/card';

export function ReportOverview({
  questions,
  onSelect,
}: {
  questions: ReportQuestion[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const answered = questions.filter((q) => q.answered).length,
    mains = questions.filter((q) => !q.followUp).length;
  const rows = questions.flatMap((q) =>
    q.findings.map((f) => ({ f, group: feedbackGroup(f), question: questionName(q) })),
  );
  const stats = [
    {
      key: 'demonstrated',
      label: '已展现',
      icon: CheckCheck,
      color: 'bg-status-demonstrated',
      ink: 'text-status-demonstrated',
    },
    {
      key: 'practice',
      label: '待练习',
      icon: PenLine,
      color: 'bg-status-gap',
      ink: 'text-status-gap',
    },
    {
      key: 'clarify',
      label: '待澄清',
      icon: CircleHelp,
      color: 'bg-status-unverified',
      ink: 'text-status-unverified',
    },
  ].map((s) => ({ ...s, count: rows.filter((row) => row.group === s.key).length }));
  return (
    <Card
      variant="raised"
      className="grid gap-5 p-5 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] sm:items-center sm:gap-8 sm:p-6"
    >
      <div className="flex items-center gap-4">
        <div className="relative grid size-[76px] shrink-0 place-items-center">
          <svg
            viewBox="0 0 80 80"
            aria-hidden
            className="absolute inset-0 size-full -rotate-90 fill-none"
            strokeWidth="5"
          >
            <circle cx="40" cy="40" r="35" className="stroke-track" />
            {answered > 0 && (
              <circle
                cx="40"
                cy="40"
                r="35"
                className="stroke-primary"
                pathLength="100"
                strokeLinecap="round"
                strokeDasharray={`${(100 * answered) / questions.length} 100`}
              />
            )}
          </svg>
          <span className="text-title font-semibold tabular-nums" aria-hidden>
            {answered}
            <span className="text-meta text-muted-foreground"> / {questions.length}</span>
          </span>
        </div>
        <div className="grid gap-1">
          <h2 className="text-meta text-muted-foreground flex items-center gap-1.5">
            <ListChecks aria-hidden className="size-4" />
            本场作答
          </h2>
          <p className="text-title font-semibold">
            已回答 {answered} 道<span className="sr-only">，共 {questions.length} 道</span>
          </p>
          <p className="text-caption text-muted-foreground">
            {mains} 道主问题 · {questions.length - mains} 次追问
          </p>
        </div>
      </div>
      <div className="border-raised-border grid gap-3 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
        <h2 className="text-meta text-muted-foreground flex items-center gap-1.5">
          <ChartNoAxesColumnIncreasing aria-hidden className="size-4" />
          本场反馈分布
        </h2>
        <div aria-hidden className="bg-track flex h-2 gap-0.5 overflow-hidden rounded-full">
          {stats
            .filter((s) => s.count)
            .map((s) => (
              <div key={s.key} className={s.color} style={{ flex: s.count }} />
            ))}
        </div>
        <ul className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {stats.map(({ key, label, icon: Icon, ink, count }) => (
            <li key={key}>
              <button
                type="button"
                disabled={!count}
                aria-expanded={open === key}
                aria-controls="review-overview-findings"
                className={cn(
                  'text-meta inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5',
                  count && 'hover:bg-card',
                  open === key && 'bg-card',
                )}
                onClick={() => setOpen(open === key ? null : key)}
              >
                <Icon className={'size-4 ' + ink} aria-hidden />
                {label}
                <strong className="tabular-nums">{count}</strong>
                {count > 0 && (
                  <ChevronDown
                    aria-hidden
                    className={cn('size-3.5', open === key && 'rotate-180')}
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div id="review-overview-findings" hidden={!open} className="sm:col-span-2">
        <ul className="border-raised-border divide-raised-border divide-y border-t">
          {rows
            .filter((row) => row.group === open)
            .map(({ f, question }) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="hover:bg-card rounded-item grid w-full gap-1 px-2 py-3 text-left"
                  onClick={() => {
                    setOpen(null);
                    onSelect(f.id);
                  }}
                >
                  <span className="text-caption text-primary-soft-foreground flex items-center gap-1.5 font-semibold">
                    {question}
                    <ArrowDownRight aria-hidden className="size-3.5" />
                  </span>
                  <span className="text-meta wrap-anywhere">
                    {f.claim || f.reason || '需要补充或澄清'}
                  </span>
                </button>
              </li>
            ))}
        </ul>
      </div>
    </Card>
  );
}
