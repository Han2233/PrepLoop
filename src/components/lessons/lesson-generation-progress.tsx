import { Circle, CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import {
  lessonGenerationProgress,
  type LessonGenerationSnapshot,
  type LessonGenerationStageState,
} from '@/lib/lesson-generation';
import { cn } from '@/lib/utils';
import { ElapsedTime } from './elapsed-time';

const stateText: Record<LessonGenerationStageState, string> = {
  done: '已完成',
  current: '进行中',
  stopped: '已中断',
  pending: '未开始',
};

function StageIcon({ state }: { state: LessonGenerationStageState }) {
  if (state === 'done') return <CircleCheck aria-hidden className="text-success size-4 shrink-0" />;
  if (state === 'stopped')
    return <CircleAlert aria-hidden className="text-error-foreground size-4 shrink-0" />;
  if (state === 'current')
    return (
      <LoaderCircle aria-hidden className="text-primary size-4 shrink-0 motion-safe:animate-spin" />
    );
  return <Circle aria-hidden className="text-subtle-foreground size-4 shrink-0" />;
}

export function LessonGenerationProgress({
  generation,
  attemptStartedAt,
  elapsedMs,
  typical,
}: {
  generation: LessonGenerationSnapshot;
  attemptStartedAt: string;
  /** Measured by the server when the page was read; negative while a retry waits for its turn. */
  elapsedMs: number;
  typical: { minutes: number; samples: number } | null;
}) {
  const progress = lessonGenerationProgress(generation);
  const active = generation.status === 'queued' || generation.status === 'running';
  return (
    <section aria-label="生成进度" className="grid gap-4">
      <p aria-live="polite" className="text-body">
        {progress.activity}
      </p>
      <ol className="grid gap-1">
        {progress.stages.map((stage) => (
          <li
            key={stage.id}
            aria-current={stage.state === 'current' ? 'step' : undefined}
            className={cn(
              'rounded-item flex items-center gap-2.5 px-3 py-1.5',
              stage.state === 'current' &&
                'bg-primary-soft text-primary-soft-foreground font-medium',
              stage.state === 'pending' && 'text-muted-foreground',
            )}
          >
            <StageIcon state={stage.state} />
            <span>{stage.label}</span>
            <span className="sr-only">（{stateText[stage.state]}）</span>
          </li>
        ))}
      </ol>
      {active &&
        (elapsedMs >= 0 ? (
          <p className="text-meta text-muted-foreground">
            本次已用时 <ElapsedTime since={attemptStartedAt} initialMs={elapsedMs} />
            {typical &&
              (typical.samples > 1
                ? `。你之前的短课一般需要约 ${typical.minutes} 分钟。`
                : `。上一节短课用了约 ${typical.minutes} 分钟。`)}
          </p>
        ) : (
          <p className="text-meta text-muted-foreground">刚才的请求没有完成，稍后会自动重试。</p>
        ))}
    </section>
  );
}
