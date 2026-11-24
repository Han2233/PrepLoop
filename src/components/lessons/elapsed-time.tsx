'use client';

import { useEffect, useState } from 'react';
import { formatElapsed } from '@/lib/lesson-generation';

// The server supplies the first value, so hydration matches; the client then ticks every second.
export function ElapsedTime({ since, initialMs }: { since: string; initialMs: number }) {
  const [ms, setMs] = useState(initialMs);
  useEffect(() => {
    const start = Date.parse(since);
    const tick = () => setMs(Date.now() - start);
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return <span className="tabular-nums">{formatElapsed(ms)}</span>;
}
