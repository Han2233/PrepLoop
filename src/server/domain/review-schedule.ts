import type { IssueType } from '../../lib/review-status';

export interface ReviewSample {
  material: boolean;
  size: number;
  durationMs: number;
}

export interface ReviewDispatch {
  schedule: 'length' | 'history' | 'spare';
  history?: readonly ReviewSample[];
  // Reserved by the caller for this job only. Production never assumes idle slots.
  spareSlots?: number;
}

function median(times: number[]) {
  times.sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  return (times[middle]! + times[Math.floor((times.length - 1) / 2)]!) / 2;
}

// Only compare questions of similar size. Both kinds need a stable local baseline.
// With no prior signal, keep the established length order (including stable ties).
function historicalOrder(samples: readonly ReviewSample[]) {
  const bucket = (size: number) => Math.floor(Math.log2(Math.max(64, size)));
  const groups = new Map<number, { material: number[]; plain: number[] }>();
  for (const { material, size, durationMs } of samples) {
    if (!(size > 0 && durationMs > 0 && Number.isFinite(durationMs))) continue;
    const key = bucket(size);
    const group = groups.get(key) ?? { material: [], plain: [] };
    (material ? group.material : group.plain).push(durationMs);
    groups.set(key, group);
  }
  const earlier = new Map<number, boolean>();
  for (const [key, { material, plain }] of groups) {
    if (material.length < 3 || plain.length < 3) continue;
    const first = median(material);
    const second = median(plain);
    if (Math.max(first, second) >= 1.25 * Math.min(first, second)) earlier.set(key, first > second);
  }
  return (size: number, material: boolean) => ({
    bucket: bucket(size),
    priority: earlier.get(bucket(size)) === material ? 1 : 0,
  });
}

// Work on the same immutable transcript. Only the dispatch order changes.
// Retain the opening exchange, then start longer answers on the additional workers.
export function scheduleReview<T>(
  pending: readonly T[],
  attempt: number,
  size: (item: T) => number,
  dispatch?: ReviewDispatch & { hasMaterial: (item: T) => boolean },
) {
  const width = pending.length >= 7 ? 4 : pending.length >= 4 ? 3 : 2;
  const spare = dispatch?.schedule === 'spare' ? (dispatch.spareSlots ?? 0) : 0;
  const extra = width === 4 && Number.isInteger(spare) ? Math.min(2, Math.max(0, spare)) : 0;
  const concurrency = Math.min(
    pending.length,
    attempt >= 3 ? 1 : attempt === 2 ? 2 : width + extra,
  );
  if (pending.length < 4) return { items: pending, concurrency };
  const rank = historicalOrder(dispatch?.schedule === 'history' ? (dispatch.history ?? []) : []);
  const queue = pending.map((item) => {
    const length = size(item);
    return { item, size: length, ...rank(length, dispatch?.hasMaterial(item) ?? false) };
  });
  const spoken = queue.filter((entry) => entry.size > 0);
  const items = [
    ...spoken.slice(0, 2),
    ...spoken
      .slice(2)
      .sort((a, b) => b.bucket - a.bucket || b.priority - a.priority || b.size - a.size),
    ...queue.filter((entry) => entry.size === 0),
  ].map(({ item }) => item);
  return { items, concurrency };
}

export function previewPriority(issue: IssueType | null) {
  switch (issue) {
    case 'knowledge_gap':
      return 0;
    case 'missing_project_detail':
    case 'unclear_expression':
      return 1;
    case 'insufficient_context':
      return 2;
    case null:
      return 3;
  }
}
