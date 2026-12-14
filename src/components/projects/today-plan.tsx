'use client';
import { useState, type ReactNode } from 'react';
import { Clock3 } from 'lucide-react';
import { Button } from '../ui/button';
import { interviewPreview, type InterviewSettings } from '@/lib/interviews';

const budgets = [5, 15, 30] as const;
type Budget = (typeof budgets)[number];

export function todayPlan(minutes: Budget, studied: boolean, settings: InterviewSettings) {
  const estimate = settings.mainQuestionCount * (3 + settings.maxFollowUps);
  if (minutes === 5) return { action: 'quick', text: '只练一道题，不追问。答完后自动生成复盘。' };
  if (minutes === 30 && estimate <= 25)
    return { action: 'mock', text: '按准备路线练一场，再用剩下的时间回看回答。' };
  if (studied)
    return {
      action: 'quick',
      text: '你已学完这节课。试着换个条件答一次，再对照复盘看看哪里说清楚了。',
    };
  return { action: 'learn', text: '先看一节短课。学完可以直接练这个考点，也可以先听下一课。' };
}

/** The time selection changes only today's suggestion, never the saved interview settings. */
export function TodayPlan({
  title,
  reason,
  studied,
  settings,
  quick,
  lesson,
  interview,
  preferences,
}: {
  title: string;
  reason: string;
  studied: boolean;
  settings: InterviewSettings;
  quick: ReactNode;
  lesson: ReactNode;
  interview: ReactNode;
  preferences: ReactNode;
}) {
  const [minutes, setMinutes] = useState<Budget>(5);
  const plan = todayPlan(minutes, studied, settings);
  return (
    <section aria-label="今天的练习建议" className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-primary-soft-foreground text-meta inline-flex items-center gap-1.5 font-semibold">
          <Clock3 aria-hidden className="size-4" />
          今天能练多久？
        </span>
        <div
          role="group"
          aria-label="今天可用的时间"
          className="bg-muted flex gap-1 rounded-full p-1"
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
      <div className="grid gap-1.5" aria-live="polite">
        <h2 className="text-title font-semibold wrap-anywhere">
          {plan.action === 'mock' ? '练一场模拟面试' : title}
        </h2>
        {plan.action !== 'mock' && <p className="text-meta text-muted-foreground">{reason}</p>}
        <p className="text-body">{plan.text}</p>
        {plan.action === 'mock' && (
          <p className="text-meta text-muted-foreground">{interviewPreview(settings)}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {plan.action === 'quick' ? quick : plan.action === 'mock' ? interview : lesson}
        {plan.action === 'mock' ? preferences : plan.action === 'learn' ? quick : lesson}
      </div>
    </section>
  );
}
