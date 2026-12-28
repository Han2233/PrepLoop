'use client';

import { Fragment, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ClipboardList,
  Search,
  Split,
  BookOpen,
  CheckCircle2,
  Clock3,
  Layers3,
  MessageSquareText,
  Repeat2,
  ScanText,
} from 'lucide-react';
import { Button } from '../ui/button';
import { interviewPreview, type InterviewSettings } from '@/lib/interviews';

const budgets = [5, 15, 30] as const;
type Budget = (typeof budgets)[number];

const icons = {
  看短课: BookOpen,
  答一题: MessageSquareText,
  看复盘: ScanText,
  已学完: CheckCircle2,
  重答原题: Repeat2,
  '1 道主问题': MessageSquareText,
  答完看复盘: ScanText,
};
export function todayPlan(
  minutes: Budget,
  studied: boolean,
  settings: InterviewSettings,
  retake = false,
) {
  const estimate = settings.mainQuestionCount * (3 + settings.maxFollowUps);
  if (minutes === 30 && settings.mainQuestionCount > 0)
    return { action: 'mock', estimate, exceedsBudget: estimate > 25 } as const;
  if (studied && retake) return { action: 'retake', path: ['已学完', '重答原题'] } as const;
  if (studied) return { action: 'quick', path: ['已学完', '答一题', '看复盘'] } as const;
  if (minutes === 5) return { action: 'quick', path: ['1 道主问题', '答完看复盘'] } as const;
  return { action: 'learn', path: ['看短课', '答一题', '看复盘'] } as const;
}

/** Use only complete clauses already present in the prompt. Never infer a sequence or answer. */
export function scenarioParts(exercise: string) {
  if (!/^[^?？\n]+[?？]$/u.test(exercise)) return null;
  const parts = exercise.split(/(?<=[，。；])/u);
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((part) => part.trim().length < 4 || part.length > 25)
  )
    return null;
  return parts;
}

function Exercise({ text }: { text: string }) {
  const parts = scenarioParts(text);
  if (!parts)
    return <p className="text-body text-muted-foreground max-w-prose wrap-anywhere">{text}</p>;
  return (
    <div className="@container">
      <ol aria-label="题目情境" className="mt-2 flex flex-col gap-2 md:gap-3 @[480px]:flex-row">
        {parts.map((part, i) => {
          const question = i === parts.length - 1;
          const Icon = question
            ? Search
            : /分钟|小时|秒|时刻|时间/.test(part)
              ? Clock3
              : i
                ? Split
                : ClipboardList;
          return (
            <li key={i} className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
              <div className="bg-card/75 rounded-item shadow-card text-meta md:text-body flex h-full min-w-0 flex-1 flex-row items-start gap-3 p-3 font-medium wrap-anywhere lg:p-5 @[480px]:flex-col">
                <Icon aria-hidden className="text-primary-soft-foreground size-5 shrink-0" />
                <span>{part.replace(/[，。；]$/u, '')}</span>
              </div>
              {!question && (
                <ArrowRight
                  aria-hidden
                  className="text-subtle-foreground hidden size-3.5 shrink-0 @[480px]:block"
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The duration only changes today's primary action, never the saved interview settings. */
export function TodayPlan({
  title,
  area,
  exercise,
  details,
  progress,
  followUp,
  studied,
  settings,
  quick,
  lesson,
  alternative,
  replay,
  interview,
  retake,
  initialMinutes = 15,
}: {
  title: string;
  area?: string;
  exercise?: string;
  details?: ReactNode;
  progress?: ReactNode;
  followUp?: ReactNode;
  studied: boolean;
  settings: InterviewSettings;
  quick: ReactNode;
  lesson: ReactNode;
  alternative: ReactNode;
  replay: ReactNode;
  interview: ReactNode;
  retake?: ReactNode;
  initialMinutes?: Budget;
}) {
  const [minutes, setMinutes] = useState<Budget>(initialMinutes);
  const plan = todayPlan(minutes, studied, settings, !!retake);
  const useFollowUp = followUp && plan.action !== 'retake' && plan.action !== 'mock';
  const prompt = exercise && exercise !== title ? exercise : null;
  return (
    <section aria-label="今天的练习建议" className="grid min-w-0 gap-6 lg:gap-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <span className="text-primary-soft-foreground text-meta inline-flex items-center gap-1.5 font-semibold">
          {area ? (
            <>
              <Layers3 aria-hidden className="size-4 shrink-0" />
              {area}
            </>
          ) : (
            <>
              <Clock3 aria-hidden className="size-4" />
              今天能练多久？
            </>
          )}
        </span>
        <div
          role="group"
          aria-label="今天可用的时间"
          className="bg-muted flex gap-0.5 rounded-full p-1"
        >
          {budgets.map((n) => (
            <Button
              key={n}
              size="sm"
              type="button"
              aria-pressed={minutes === n}
              variant={minutes === n ? 'secondary' : 'ghost'}
              onClick={() => setMinutes(n)}
            >
              {n} 分钟
            </Button>
          ))}
        </div>
      </div>
      <div className="grid gap-3" aria-live="polite" aria-atomic="true">
        {progress}
        <h2 className="text-feature md:text-heading leading-snug font-bold wrap-anywhere">
          {title}
        </h2>
        {prompt && <Exercise text={prompt} />}
        {plan.action === 'mock' ? (
          <div className="grid gap-1">
            <p className="text-meta text-muted-foreground">
              综合模拟 · {interviewPreview(settings)}
            </p>
            {plan.exceedsBudget && (
              <p className="text-caption text-subtle-foreground">
                按当前设置最长约 {plan.estimate} 分钟，进入模拟页后可按需调整题量。
              </p>
            )}
          </div>
        ) : (
          !prompt &&
          !useFollowUp && (
            <div className="text-meta text-muted-foreground mt-2 flex items-center gap-1.5 md:gap-3">
              {plan.path.map((step, index) => {
                const Icon = icons[step];
                return (
                  <Fragment key={step}>
                    {index > 0 && (
                      <ArrowRight aria-hidden className="text-subtle-foreground size-3.5" />
                    )}
                    <span className="text-caption sm:text-meta inline-flex items-center gap-1.5">
                      <Icon aria-hidden className="text-primary size-5 shrink-0" />
                      {step}
                    </span>
                  </Fragment>
                );
              })}
            </div>
          )
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {useFollowUp ? (
          <>
            {followUp}
            {replay}
            {alternative}
          </>
        ) : plan.action === 'learn' ? (
          <>
            {lesson}
            {alternative}
          </>
        ) : plan.action === 'mock' ? (
          <>
            {interview}
            {replay}
          </>
        ) : (
          <>
            {plan.action === 'retake' ? retake : quick}
            {replay}
          </>
        )}
      </div>
      {details}
    </section>
  );
}
