import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import type { LessonV2Meta } from '@/lib/lesson-v2';
import { Card } from '../../ui/card';
import { SpeakBackFinale } from './speak-back-finale';

export function DrillCardView({
  lessonId,
  title,
  v2,
  summary,
  visual,
  practiceHref,
  practiceLabel,
  footer,
}: {
  lessonId: string;
  title: string;
  v2: LessonV2Meta;
  summary?: string;
  visual?: ReactNode;
  practiceHref: string;
  practiceLabel?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-[780px] min-w-0 gap-4">
      <Card variant="raised" className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="bg-primary-soft text-primary-soft-foreground text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium">
            <Sparkles aria-hidden className="size-3.5" />
            速记演练卡
          </span>
          <span className="text-caption text-muted-foreground">60 秒面试口述模板</span>
        </div>
        <h2 className="text-title font-semibold wrap-anywhere">{title}</h2>
        <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-line">{v2.pitch60s}</p>
      </Card>

      {(visual || summary) && (
        <Card className="grid min-w-0 gap-3">
          {visual}
          {summary && (
            <p className="text-body text-muted-foreground leading-relaxed wrap-anywhere whitespace-pre-line">
              {summary}
            </p>
          )}
        </Card>
      )}

      <SpeakBackFinale
        lessonId={lessonId}
        traps={v2.interviewTraps}
        drill={v2.speakBackDrill}
        practiceHref={practiceHref}
        practiceLabel={practiceLabel}
      />

      {footer}
    </div>
  );
}
