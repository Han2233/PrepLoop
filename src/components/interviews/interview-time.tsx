'use client';

import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';

export function answerTimeLeft(remainingMs: number, presentedAt: string | undefined, now: number) {
  const startedAt = presentedAt ? Date.parse(presentedAt) : NaN;
  const elapsed = Number.isFinite(startedAt) ? Math.max(0, now - startedAt) : 0;
  return Math.max(0, remainingMs - elapsed);
}

export function InterviewTime({
  remainingMs,
  presentedAt,
  asOfMs,
}: {
  remainingMs: number;
  presentedAt?: string;
  asOfMs: number;
}) {
  const initial = answerTimeLeft(remainingMs, presentedAt, asOfMs);
  const [tick, setTick] = useState<{ frame: number; elapsed: number }>();
  const left = tick?.frame === asOfMs ? Math.max(0, initial - tick.elapsed) : initial;
  useEffect(() => {
    if (!presentedAt || initial <= 0) return;
    const mountedAt = performance.now();
    const interval = window.setInterval(() => {
      const elapsed = performance.now() - mountedAt;
      setTick({ frame: asOfMs, elapsed });
      if (elapsed >= initial) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [asOfMs, initial, presentedAt]);

  const seconds = Math.ceil(left / 1000);
  const duration = seconds >= 60 ? Math.ceil(seconds / 60) + ' 分钟' : seconds + ' 秒';
  return (
    <p className="text-meta text-muted-foreground inline-flex items-center gap-1.5">
      <Clock3 aria-hidden className="size-4 shrink-0" />
      {left > 0 ? (
        '约剩 ' + duration + ' 作答时间'
      ) : (
        <span role="status">
          {presentedAt ? '作答时间已到，提交后会保留本次回答并结束面试。' : '作答时间已到。'}
        </span>
      )}
    </p>
  );
}
