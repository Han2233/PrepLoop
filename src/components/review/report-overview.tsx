import { ChevronDown, ChevronRight, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import {
  actionLabels,
  feedbackGroup,
  firstFindingOf,
  questionName,
  type ActionRanking,
  type ReportQuestion,
  type ReviewActionItem,
} from '@/lib/review-detail';
import { Card } from '../ui/card';
import { actionIcons, groupStyles } from './feedback-groups';

const tileOrder = ['demonstrated', 'practice', 'clarify'] as const;
/** Follow-up actions shown before the list folds. */
const shownActions = 5;

/**
 * The review's one raised block (O1-29): answered questions, the three feedback counts that
 * each open their first finding, and the follow-up actions still to do, merged per skill for
 * study and in the learning planner's order with its reasons (O1-17); each opens its first
 * finding. Every number is counted from verified findings; withdrawn drafts are never counted.
 */
export function ReportOverview({
  questions,
  actions: items = [],
  ranking = 'unavailable',
  onSelect,
  lead,
}: {
  questions: ReportQuestion[];
  actions?: ReviewActionItem[];
  ranking?: ActionRanking;
  onSelect: (findingId: string) => void;
  lead?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const answered = questions.filter((q) => q.answered).length,
    mains = questions.filter((q) => !q.followUp).length;
  const findings = questions.flatMap((q) => q.findings);
  const hasFeedback = findings.some((f) => f.verdict !== 'withdraw');
  const owners = new Map(questions.flatMap((q) => q.findings.map((f) => [f.id, q] as const)));
  const actions = items.filter((item) => item.state === 'pending');
  const done = items.length - actions.length;
  const visibleActions = expanded ? actions : actions.slice(0, shownActions);
  return (
    <Card
      variant="raised"
      aria-label="本场概览"
      className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-7"
    >
      {lead && <div className="min-w-0 lg:col-span-2">{lead}</div>}
      <div className="grid min-w-0 content-start gap-5">
        <div className="flex items-center gap-4">
          <div className="relative grid size-[76px] shrink-0 place-items-center">
            <svg
              viewBox="0 0 80 80"
              aria-hidden
              className="absolute inset-0 size-full -rotate-90 fill-none"
              strokeWidth="6"
            >
              <circle cx="40" cy="40" r="34" className="stroke-track" />
              {answered > 0 && (
                <circle
                  cx="40"
                  cy="40"
                  r="34"
                  className="stroke-primary"
                  pathLength="100"
                  strokeLinecap="round"
                  strokeDasharray={`${(100 * answered) / questions.length} 100`}
                />
              )}
            </svg>
            <span className="text-title font-bold tabular-nums" aria-hidden>
              {answered}
              <span className="text-meta text-muted-foreground font-semibold">
                {' '}
                / {questions.length}
              </span>
            </span>
          </div>
          <div className="grid min-w-0 gap-0.5">
            <p className="text-meta text-muted-foreground">本场作答</p>
            <p className="text-title font-bold">
              已回答 {answered} 道<span className="sr-only">，共 {questions.length} 道</span>
            </p>
            <p className="text-caption text-muted-foreground">
              {mains} 道主问题 · {questions.length - mains} 次追问
            </p>
          </div>
        </div>
        {hasFeedback && (
          <ul aria-label="本场反馈" className="grid grid-cols-3 gap-2 sm:gap-2.5">
            {tileOrder.map((group) => {
              const { label, icon: Icon, ink, hover } = groupStyles[group];
              const count = findings.filter((f) => feedbackGroup(f) === group).length;
              const first = firstFindingOf(questions, group);
              return (
                <li key={group} className="min-w-0">
                  <button
                    type="button"
                    disabled={!first}
                    aria-label={label + ' ' + count + ' 条' + (first ? '，定位到第一条' : '')}
                    onClick={() => first && onSelect(first.id)}
                    className={cn(
                      'rounded-item border-border bg-card grid w-full justify-items-start gap-0.5 border px-3 py-2.5 text-left transition-colors disabled:cursor-default sm:px-3.5 sm:py-3',
                      hover,
                    )}
                  >
                    <Icon aria-hidden className={cn('size-[18px]', ink)} />
                    <span aria-hidden className="text-heading leading-tight font-bold tabular-nums">
                      {count}
                    </span>
                    <span aria-hidden className="text-meta text-muted-foreground font-semibold">
                      {label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {!hasFeedback && !items.length ? (
        <p className="text-body text-muted-foreground self-center">本场没有保留的反馈。</p>
      ) : (
        <section
          aria-labelledby="review-actions-title"
          className="rounded-item bg-card shadow-card grid min-w-0 content-start gap-2 px-3 pt-3.5 pb-2.5"
        >
          <h2
            id="review-actions-title"
            className="text-title flex items-center gap-2 px-1.5 font-semibold"
          >
            <ListChecks aria-hidden className="text-primary-soft-foreground size-[18px]" />
            本场后续行动
            <span className="bg-muted text-muted-foreground text-caption grid h-[22px] min-w-[22px] place-items-center rounded-full px-1.5 font-bold tabular-nums">
              {actions.length}
            </span>
          </h2>
          {ranking === 'pending' && actions.length > 1 && (
            <p className="text-caption text-subtle-foreground px-1.5">
              学习规划正在按准备路线排序…
            </p>
          )}
          {actions.length ? (
            <ul className="grid gap-1">
              {visibleActions.map((item) => {
                const lead = findings.find((f) => f.id === item.findingIds[0]);
                const group = lead ? feedbackGroup(lead) : 'practice';
                const { soft, ink } = groupStyles[group === 'withdrawn' ? 'clarify' : group];
                const Icon = actionIcons[item.activity];
                const where = [
                  ...new Set(
                    item.findingIds.flatMap((id) => {
                      const q = owners.get(id);
                      return q ? [questionName(q)] : [];
                    }),
                  ),
                ].join('、');
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => onSelect(item.findingIds[0]!)}
                      className="hover:bg-muted rounded-item flex w-full items-center gap-3 px-2.5 py-2 text-left"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'grid size-8 shrink-0 place-items-center rounded-full',
                          soft,
                          ink,
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1">
                        <span className="text-meta font-semibold">
                          看反馈 · {actionLabels[item.activity]}
                        </span>
                        <span className="text-caption text-subtle-foreground wrap-anywhere">
                          {where}
                          {lead?.skill ? ' · ' + lead.skill : ''}
                        </span>
                        {item.reason && (
                          <span className="text-caption text-muted-foreground mt-0.5 wrap-anywhere">
                            {item.reason}
                          </span>
                        )}
                      </span>
                      <ChevronRight
                        aria-hidden
                        className="text-subtle-foreground size-4 shrink-0"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-meta text-muted-foreground px-1.5 pb-1">
              {done ? '本场的行动都已完成。' : '本场没有需要跟进的行动。'}
            </p>
          )}
          {done > 0 && actions.length > 0 && (
            <p className="text-caption text-subtle-foreground px-1.5">
              另有 {done} 项已完成或经复测补上
            </p>
          )}
          {actions.length > shownActions && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="text-meta text-muted-foreground hover:text-foreground hover:bg-muted inline-flex min-h-8 w-fit items-center gap-1.5 rounded-full px-2.5 font-medium"
            >
              {expanded ? '收起' : '显示其余 ' + (actions.length - shownActions) + ' 项'}
              <ChevronDown aria-hidden className={cn('size-4', expanded && 'rotate-180')} />
            </button>
          )}
        </section>
      )}
    </Card>
  );
}
