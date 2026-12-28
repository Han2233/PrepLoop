'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { createJobWatcherController, useJobSubscription, useJobWatcher } from './job-watcher';

function SharedRefreshWhilePending({ interactive }: { interactive: boolean }) {
  useJobSubscription({ interactive });
  return null;
}

function StandaloneRefreshWhilePending({ interactive }: { interactive: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const controller = createJobWatcherController({
      onRefresh: () => router.refresh(),
    });
    controller.start();
    const unsubscribe = controller.subscribe({ interactive });
    return () => {
      unsubscribe();
      controller.stop();
    };
  }, [router, interactive]);
  return null;
}

export function RefreshWhilePending({ interactive = false }: { interactive?: boolean }) {
  const watcher = useJobWatcher();
  return watcher ? (
    <SharedRefreshWhilePending interactive={interactive} />
  ) : (
    <StandaloneRefreshWhilePending interactive={interactive} />
  );
}
