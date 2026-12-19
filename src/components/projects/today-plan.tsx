'use client';

import { Fragment, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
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
  if (minutes === 30 && estimate <= 25) return { action: 'mock' } as const;
  if (studied && retake) return { action: 'retake', path: ['已学完', '重答原题'] } as const;
  if (studied) return { action: 'quick', path: ['已学完', '答一题', '看复盘'] } as const;
  if (minutes === 5) return { action: 'quick', path: ['1 道主问题', '答完看复盘'] } as const;
  return { action: 'learn', path: ['看短课', '答一题', '看复盘'] } as const;
}

/** The duration only changes today's primary action, never the saved interview settings. */
export function TodayPlan({
  title,
  studied,
  settings,
  quick,
  lesson,
  alternative,
  replay,
  interview,
  preferences,
  retake,
  initialMinutes = 15,
}: {
  title: string;
  studied: boolean;
  settings: InterviewSettings;
  quick: ReactNode;
  lesson: ReactNode;
  alternative: ReactNode;
  replay: ReactNode;
  interview: ReactNode;
  preferences: ReactNode;
  retake?: ReactNode;
  initialMinutes?: Budget;
}) {
  const [minutes, setMinutes] = useState<Budget>(initialMinutes);
  const plan = todayPlan(minutes, studied, settings, !!retake);
  return (
    <section aria-label="今天的练习建议" className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-primary-soft-foreground text-meta inline-flex items-center gap-1.5 font-semibold">
          <Clock3 aria-hidden className="size-4" />
          今天能练多久？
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
      <div className="grid gap-2.5" aria-live="polite" aria-atomic="true">
        <h2 className="text-feature sm:text-heading leading-snug font-bold wrap-anywhere">
          {plan.action === 'mock' ? '综合模拟面试' : title}
        </h2>
        {plan.action === 'mock' ? (
          <p className="text-meta text-muted-foreground">{interviewPreview(settings)}</p>
        ) : (
          <div className="text-meta text-muted-foreground flex flex-wrap items-center gap-2">
            {plan.path.map((step, index) => {
              const Icon = icons[step];
              return (
                <Fragment key={step}>
                  {index > 0 && (
                    <ArrowRight aria-hidden className="text-subtle-foreground size-3.5" />
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Icon aria-hidden className="size-4" />
                    {step}
                  </span>
                </Fragment>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {plan.action === 'learn' ? (
          <>
            {lesson}
            {alternative}
          </>
        ) : plan.action === 'mock' ? (
          <>
            {interview}
            {preferences}
          </>
        ) : (
          <>
            {plan.action === 'retake' ? retake : quick}
            {replay}
          </>
        )}
      </div>
    </section>
  );
}
