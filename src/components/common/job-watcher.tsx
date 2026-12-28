'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { jobStatusSchema } from '@/lib/job-status';

export const INTERACTIVE_POLL_INTERVAL_MS = 1_000;
export const DEFAULT_POLL_INTERVAL_MS = 2_000;
export const BACKOFF_POLL_INTERVAL_MS = 5_000;
export const BACKOFF_AFTER_MS = 30_000;
export const JOB_STATUS_ENDPOINT = '/api/jobs/status';

const jobStatusResponseSchema = z.object({
  fingerprint: z.string(),
  activeCount: z.number().int().nonnegative(),
  jobs: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      status: jobStatusSchema,
      step: z.string(),
      updatedAt: z.string(),
    }),
  ),
});

export interface JobSubscriptionOptions {
  interactive?: boolean;
}

export interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface JobWatcherControllerOptions {
  onRefresh?: () => void;
  fetchFn?: typeof fetch;
  visibility?: VisibilitySource;
  now?: () => number;
  endpoint?: string;
}

export interface JobWatcherController {
  subscribe(options?: JobSubscriptionOptions): () => void;
  setOnRefresh(callback: () => void): void;
  start(): void;
  stop(): void;
  readonly subscriberCount: number;
}

export function createJobWatcherController(
  options: JobWatcherControllerOptions = {},
): JobWatcherController {
  let onRefresh = options.onRefresh;
  const fetchFn = options.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const visibility = options.visibility ?? (typeof document !== 'undefined' ? document : undefined);
  const now = options.now ?? (() => Date.now());
  const endpoint = options.endpoint ?? JOB_STATUS_ENDPOINT;

  const subscribers = new Map<symbol, { interactive: boolean }>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlightAbort: AbortController | null = null;
  let generation = 0;
  let baselineFingerprint: string | null = null;
  let lastChangeAt: number | null = null;
  let lastPollFinishedAt: number | null = null;
  let idleStopped = false;
  let pausedByHidden = false;
  let listening = false;

  const isHidden = () => Boolean(visibility?.hidden);

  const hasInteractiveSubscriber = () => {
    for (const sub of subscribers.values()) {
      if (sub.interactive) return true;
    }
    return false;
  };

  const clearScheduledTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const abortInFlight = () => {
    if (inFlightAbort !== null) {
      inFlightAbort.abort();
      inFlightAbort = null;
    }
  };

  const getNextIntervalMs = (currentTime: number) => {
    if (lastChangeAt !== null && currentTime - lastChangeAt >= BACKOFF_AFTER_MS) {
      return BACKOFF_POLL_INTERVAL_MS;
    }
    return hasInteractiveSubscriber() ? INTERACTIVE_POLL_INTERVAL_MS : DEFAULT_POLL_INTERVAL_MS;
  };

  const schedule = (delayMs: number) => {
    if (
      subscribers.size === 0 ||
      isHidden() ||
      idleStopped ||
      timer !== null ||
      inFlightAbort !== null
    ) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void poll();
    }, delayMs);
  };

  const scheduleNext = () => {
    schedule(getNextIntervalMs(now()));
  };

  const poll = async () => {
    if (subscribers.size === 0 || isHidden() || idleStopped || inFlightAbort !== null) {
      return;
    }

    const requestGeneration = generation;
    const abort = new AbortController();
    inFlightAbort = abort;

    let response: Response;
    try {
      response = await fetchFn(endpoint, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        signal: abort.signal,
      });
    } catch {
      if (inFlightAbort === abort) inFlightAbort = null;
      if (requestGeneration !== generation || subscribers.size === 0 || isHidden() || idleStopped) {
        return;
      }
      lastPollFinishedAt = now();
      scheduleNext();
      return;
    }

    if (inFlightAbort === abort) inFlightAbort = null;
    if (requestGeneration !== generation || subscribers.size === 0 || isHidden() || idleStopped) {
      return;
    }

    if (response.status === 401) {
      idleStopped = true;
      return;
    }

    if (!response.ok) {
      lastPollFinishedAt = now();
      scheduleNext();
      return;
    }

    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      if (requestGeneration !== generation || subscribers.size === 0 || isHidden() || idleStopped) {
        return;
      }
      lastPollFinishedAt = now();
      scheduleNext();
      return;
    }

    if (requestGeneration !== generation || subscribers.size === 0 || isHidden() || idleStopped) {
      return;
    }

    const parsed = jobStatusResponseSchema.safeParse(raw);
    if (!parsed.success) {
      lastPollFinishedAt = now();
      scheduleNext();
      return;
    }

    const snapshot = parsed.data;
    const currentTime = now();
    lastPollFinishedAt = currentTime;

    if (baselineFingerprint === null) {
      baselineFingerprint = snapshot.fingerprint;
      lastChangeAt = currentTime;
      if (snapshot.activeCount === 0) {
        idleStopped = true;
        onRefresh?.();
        return;
      }
      scheduleNext();
      return;
    }

    if (snapshot.fingerprint !== baselineFingerprint) {
      baselineFingerprint = snapshot.fingerprint;
      lastChangeAt = currentTime;
      onRefresh?.();
    }

    scheduleNext();
  };

  const handleVisibilityChange = () => {
    if (isHidden()) {
      pausedByHidden = true;
      generation += 1;
      clearScheduledTimer();
      abortInFlight();
      return;
    }
    const wasPaused = pausedByHidden;
    pausedByHidden = false;
    if (
      subscribers.size > 0 &&
      !idleStopped &&
      timer === null &&
      inFlightAbort === null &&
      (wasPaused || baselineFingerprint === null)
    ) {
      schedule(0);
    }
  };

  const resetPollingSession = () => {
    generation += 1;
    clearScheduledTimer();
    abortInFlight();
    baselineFingerprint = null;
    lastChangeAt = null;
    lastPollFinishedAt = null;
    idleStopped = false;
    pausedByHidden = false;
  };

  return {
    get subscriberCount() {
      return subscribers.size;
    },

    setOnRefresh(callback: () => void) {
      onRefresh = callback;
    },

    start() {
      if (visibility && !listening) {
        visibility.addEventListener('visibilitychange', handleVisibilityChange);
        listening = true;
      }
      if (subscribers.size > 0 && !isHidden() && !idleStopped) {
        schedule(0);
      }
    },

    stop() {
      if (visibility && listening) {
        visibility.removeEventListener('visibilitychange', handleVisibilityChange);
        listening = false;
      }
      generation += 1;
      clearScheduledTimer();
      abortInFlight();
    },

    subscribe(subOptions: JobSubscriptionOptions = {}) {
      const interactive = Boolean(subOptions.interactive);
      const wasEmpty = subscribers.size === 0;
      const wasInteractive = hasInteractiveSubscriber();
      const token = Symbol('job-watcher-subscriber');
      subscribers.set(token, { interactive });

      if (wasEmpty || idleStopped) {
        resetPollingSession();
        if (!isHidden()) {
          schedule(0);
        }
      } else if (interactive && !wasInteractive) {
        const currentTime = now();
        lastChangeAt = currentTime;
        if (timer !== null) {
          clearScheduledTimer();
          const remaining =
            lastPollFinishedAt === null
              ? 0
              : Math.max(0, INTERACTIVE_POLL_INTERVAL_MS - (currentTime - lastPollFinishedAt));
          schedule(remaining);
        }
      }

      return () => {
        if (!subscribers.delete(token)) return;
        if (subscribers.size === 0) {
          resetPollingSession();
        }
      };
    },
  };
}

const JobWatcherContext = createContext<JobWatcherController | null>(null);

export function useJobWatcher(): JobWatcherController | null {
  return useContext(JobWatcherContext);
}

export function useJobSubscription({ interactive = false }: JobSubscriptionOptions = {}): void {
  const watcher = useContext(JobWatcherContext);
  useEffect(() => {
    if (!watcher) return;
    return watcher.subscribe({ interactive });
  }, [watcher, interactive]);
}

export function JobWatcherProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [controller] = useState(() => createJobWatcherController());

  useEffect(() => {
    controller.setOnRefresh(() => router.refresh());
  }, [controller, router]);

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);

  return <JobWatcherContext.Provider value={controller}>{children}</JobWatcherContext.Provider>;
}
