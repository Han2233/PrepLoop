'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function RefreshWhilePending({ interactive = false }: { interactive?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    // Avoid repeatedly fetching a whole page at the fast rate during a long queue.
    const started = performance.now();
    let timer: number;
    function schedule() {
      timer = window.setTimeout(
        () => {
          refresh();
          schedule();
        },
        interactive && performance.now() - started < 10000
          ? 450
          : interactive && performance.now() - started < 25000
            ? 1000
            : 2500,
      );
    }
    schedule();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, interactive]);
  return null;
}
