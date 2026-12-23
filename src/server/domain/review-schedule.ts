import type { IssueType } from '../../lib/review-status';

// Work on the same immutable transcript. Only the dispatch order changes.
// Retain the opening exchange, then start longer answers on the additional workers.
export function scheduleReview<T>(
  pending: readonly T[],
  attempt: number,
  size: (item: T) => number,
) {
  const width = pending.length >= 7 ? 4 : pending.length >= 4 ? 3 : 2;
  const concurrency = Math.min(pending.length, attempt >= 3 ? 1 : attempt === 2 ? 2 : width);
  if (pending.length < 4) return { items: pending, concurrency };
  const queue = pending.map((item) => ({ item, size: size(item) }));
  const spoken = queue.filter((entry) => entry.size > 0);
  const items = [
    ...spoken.slice(0, 2),
    ...spoken.slice(2).sort((a, b) => b.size - a.size),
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
