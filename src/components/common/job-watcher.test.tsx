import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  BACKOFF_AFTER_MS,
  BACKOFF_POLL_INTERVAL_MS,
  createJobWatcherController,
  DEFAULT_POLL_INTERVAL_MS,
  INTERACTIVE_POLL_INTERVAL_MS,
  JobWatcherProvider,
  type VisibilitySource,
} from './job-watcher';
import { RefreshWhilePending } from './refresh-while-pending';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

interface MockVisibility extends VisibilitySource {
  setHidden(next: boolean): void;
  readonly listenerCount: number;
}

function createMockVisibility(initialHidden = false): MockVisibility {
  let hidden = initialHidden;
  const listeners = new Set<() => void>();
  return {
    get hidden() {
      return hidden;
    },
    get listenerCount() {
      return listeners.size;
    },
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setHidden(next: boolean) {
      hidden = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function jsonResponse(
  body: {
    fingerprint: string;
    activeCount: number;
    jobs?: { id: string; type: string; status: string; step: string; updatedAt: string }[];
  },
  status = 200,
) {
  return new Response(JSON.stringify({ jobs: [], ...body }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('makes zero network requests when there are no subscribers', async () => {
  const fetchFn = vi.fn<typeof fetch>();
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });

  controller.start();
  await vi.advanceTimersByTimeAsync(60_000);
  visibility.setHidden(true);
  visibility.setHidden(false);
  await vi.advanceTimersByTimeAsync(60_000);

  expect(fetchFn).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  controller.stop();
  expect(visibility.listenerCount).toBe(0);
});

it('deduplicates concurrent subscribers into a single polling loop and stops when all unmount', async () => {
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => jsonResponse({ fingerprint: 'fp-1', activeCount: 1 }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsub1 = controller.subscribe({ interactive: false });
  const unsub2 = controller.subscribe({ interactive: false });
  expect(controller.subscriberCount).toBe(2);

  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();

  // Removing one subscriber keeps the single polling timer alive.
  unsub1();
  expect(controller.subscriberCount).toBe(1);
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3);

  // Removing the last subscriber immediately cancels polling.
  unsub2();
  expect(controller.subscriberCount).toBe(0);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(onRefresh).not.toHaveBeenCalled();

  controller.stop();
});

it('calls router.refresh only when the job fingerprint changes', async () => {
  let fingerprint = 'fp-1';
  let activeCount = 1;
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => jsonResponse({ fingerprint, activeCount }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsub = controller.subscribe({ interactive: false });

  // First poll establishes baseline without refreshing.
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(0);

  // Unchanged fingerprint produces zero refreshes.
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(onRefresh).toHaveBeenCalledTimes(0);

  // Fingerprint changes -> triggers exactly one refresh.
  fingerprint = 'fp-2';
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  // Subsequent poll with same new fingerprint -> no additional refresh.
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(4);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  // Completion changes fingerprint again -> triggers one more refresh.
  fingerprint = 'fp-3';
  activeCount = 0;
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(5);
  expect(onRefresh).toHaveBeenCalledTimes(2);

  unsub();
  controller.stop();
});

it('triggers one refresh and stops when activeCount is already 0 on the first poll', async () => {
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => jsonResponse({ fingerprint: 'fp-done', activeCount: 0 }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsub = controller.subscribe({ interactive: true });

  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  // Stays stopped even if time passes or tab visibility toggles.
  await vi.advanceTimersByTimeAsync(60_000);
  visibility.setHidden(true);
  visibility.setHidden(false);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  unsub();
  controller.stop();
});

it('uses 1000ms for interactive subscribers, 2000ms otherwise, and backs off to 5000ms after 30s', async () => {
  let fingerprint = 'fp-1';
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => jsonResponse({ fingerprint, activeCount: 1 }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsubNormal = controller.subscribe({ interactive: false });
  const unsubInteractive = controller.subscribe({ interactive: true });

  // Baseline poll at t = 0.
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);

  // Interactive rate: 1000ms.
  await vi.advanceTimersByTimeAsync(INTERACTIVE_POLL_INTERVAL_MS - 1);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchFn).toHaveBeenCalledTimes(2);

  // Unmounting interactive subscriber drops back to 2000ms for the next poll.
  unsubInteractive();
  await vi.advanceTimersByTimeAsync(INTERACTIVE_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3); // was already scheduled at 1000ms before unmount
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS - 1);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchFn).toHaveBeenCalledTimes(4);

  // Advance to exactly t = 30_000 (currently at t = 4_000) with no fingerprint change -> next poll backs off to 5000ms.
  await vi.advanceTimersByTimeAsync(BACKOFF_AFTER_MS - 4_000);
  const callsAtBackoff = fetchFn.mock.calls.length;
  await vi.advanceTimersByTimeAsync(BACKOFF_POLL_INTERVAL_MS - 1);
  expect(fetchFn).toHaveBeenCalledTimes(callsAtBackoff);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchFn).toHaveBeenCalledTimes(callsAtBackoff + 1);

  // Once fingerprint changes, backoff resets back to 2000ms.
  fingerprint = 'fp-changed';
  await vi.advanceTimersByTimeAsync(BACKOFF_POLL_INTERVAL_MS);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  const callsAfterChange = fetchFn.mock.calls.length;
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(callsAfterChange + 1);

  // Adding an interactive subscriber mid-wait tightens the pending 2000ms timer to 1000ms.
  const callsBeforeUpgrade = fetchFn.mock.calls.length;
  await vi.advanceTimersByTimeAsync(400);
  const unsubUrgent = controller.subscribe({ interactive: true });
  await vi.advanceTimersByTimeAsync(599);
  expect(fetchFn).toHaveBeenCalledTimes(callsBeforeUpgrade);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchFn).toHaveBeenCalledTimes(callsBeforeUpgrade + 1);

  unsubUrgent();
  unsubNormal();
  controller.stop();
});

it('pauses immediately when the tab becomes hidden and resumes cleanly when visible', async () => {
  let fingerprint = 'fp-1';
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => jsonResponse({ fingerprint, activeCount: 1 }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(false);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsub = controller.subscribe({ interactive: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);

  // Hide the tab -> polling pauses immediately with zero requests while hidden.
  visibility.setHidden(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();

  // Fingerprint changes while tab is hidden; becoming visible resumes immediately and refreshes.
  fingerprint = 'fp-after-return';
  visibility.setHidden(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(onRefresh).toHaveBeenCalledTimes(1);

  // Normal interval continues after resuming.
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3);

  unsub();
  controller.stop();
});

it('does not fetch while mounted in an already-hidden tab and recovers after transient errors', async () => {
  const fetchFn = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('network blip'))
    .mockResolvedValueOnce(jsonResponse({ fingerprint: 'fp-1', activeCount: 1 }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  const onRefresh = vi.fn();
  const visibility = createMockVisibility(true);
  const controller = createJobWatcherController({ fetchFn, onRefresh, visibility });
  controller.start();

  const unsub = controller.subscribe({ interactive: false });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchFn).not.toHaveBeenCalled();

  // Tab becomes visible -> first attempt fails transiently, retries after interval.
  visibility.setHidden(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();

  // 401 response stops polling so logged-out sessions do not loop.
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchFn).toHaveBeenCalledTimes(3);

  unsub();
  controller.stop();
});

it('renders JobWatcherProvider and RefreshWhilePending cleanly during SSR both inside and outside provider', () => {
  const inside = renderToStaticMarkup(
    <JobWatcherProvider>
      <RefreshWhilePending />
      <RefreshWhilePending interactive />
      <p>workspace</p>
    </JobWatcherProvider>,
  );
  expect(inside).toBe('<p>workspace</p>');

  const standalone = renderToStaticMarkup(<RefreshWhilePending />);
  expect(standalone).toBe('');
});
