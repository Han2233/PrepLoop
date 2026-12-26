import { z } from 'zod';

const id = z.string().trim().min(1).max(40);
const ids = z.array(id).max(16);
const position = z.int().min(1).max(16);
export const exampleProbe = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rank'),
    before: ids.min(1),
    after: ids.min(1),
    eligible: ids,
    k: position,
    hits: z.tuple([z.boolean(), z.boolean()]),
  }),
  z.strictObject({
    kind: z.literal('sets'),
    before: ids,
    after: ids,
    change: z.enum(['same', 'gain', 'loss', 'both']),
  }),
  z.strictObject({
    kind: z.literal('rows'),
    data: z
      .array(z.tuple([id, id.nullable()]))
      .min(1)
      .max(16),
    groups: position,
    distinct: z.int().min(0).max(16),
  }),
  z.strictObject({
    kind: z.literal('events'),
    starts: ids.min(2),
    ends: z.array(position).min(2).max(16),
    policy: z.enum(['firstFinished', 'lastStarted']),
    winner: position,
  }),
  z.strictObject({
    kind: z.literal('requires'),
    all: ids.min(1),
    present: ids,
    allowed: z.boolean(),
  }),
]);

// Remove only one occurrence per match so that equal totals cannot mask a
// missing identity replaced by a second occurrence of another identity.
function difference(left: string[], right: string[]) {
  const remaining = [...right];
  return left.filter((item) => {
    const index = remaining.indexOf(item);
    if (index === -1) return true;
    remaining.splice(index, 1);
    return false;
  });
}

// Only fixed operations on bounded JSON data. The caller can forward the
// constant error messages without echoing model-authored text.
export function runExampleProbe(probe: z.infer<typeof exampleProbe>) {
  const { kind } = probe;
  switch (probe.kind) {
    case 'rank': {
      const { before, after, eligible, k, hits } = probe;
      const size = before.length;
      if (
        k > size ||
        new Set(before).size !== size ||
        after.length !== size ||
        difference(before, after).length
      )
        return 'Rank the same unique items twice and choose a cutoff within the list.';
      const inspect = (cutoff: number) => ({
        k: cutoff,
        hits: [before, after].map((items) =>
          items.slice(0, cutoff).some((item) => eligible.includes(item)),
        ),
      });
      const computed = inspect(k);
      if (computed.hits.some((hit, i) => hit !== hits[i]))
        return 'Check eligibility within the stated cutoff in each order.';
      return { kind, computed, contrast: inspect(k === size ? 1 : size) };
    }
    case 'sets': {
      const { before, after } = probe;
      const missing = difference(before, after);
      const extra = difference(after, before);
      const change = missing.length
        ? extra.length
          ? 'both'
          : 'loss'
        : extra.length
          ? 'gain'
          : 'same';
      if (change !== probe.change)
        return 'Count both missing and additional occurrences, including duplicates.';
      return {
        kind,
        computed: { change, missing, extra },
        contrast: {
          sameSize: before.length === after.length,
          sameDistinct:
            missing.every((id) => after.includes(id)) && extra.every((id) => before.includes(id)),
        },
      };
    }
    case 'rows': {
      const { data } = probe;
      const groups = [...new Set(data.map(([key]) => key))].map((key) => {
        const rows = data.filter(([group]) => key === group);
        return {
          key,
          rows: rows.length,
          distinct: new Set(rows.map(([, value]) => value).filter((v) => v !== null)).size,
        };
      });
      const distinct = new Set(data.map(([, value]) => value).filter((v) => v !== null)).size;
      if (groups.length !== probe.groups || distinct !== probe.distinct)
        return 'Count unique group keys and distinct non-null identities across all rows.';
      return {
        kind,
        computed: { groups, distinct },
        contrast: { sumOfDistinct: groups.reduce((total, row) => total + row.distinct, 0) },
      };
    }
    case 'events': {
      const { starts, ends, policy } = probe;
      if (
        new Set(ends).size !== starts.length ||
        ends.length !== starts.length ||
        ends.some((n) => n > starts.length)
      )
        return 'Use each one-based start index once in the completion order.';
      const first = ends[0]!;
      const last = starts.length;
      const winner = policy === 'firstFinished' ? first : last;
      if (winner !== probe.winner)
        return 'Return the winning start index under the specified policy.';
      const matchingValue = starts.flatMap((item, i) =>
        item === starts[winner - 1] ? [i + 1] : [],
      );
      return {
        kind,
        computed: { policy, winner, matchingValue },
        contrast:
          policy === 'firstFinished'
            ? { policy: 'lastStarted', winner: last }
            : { policy: 'firstFinished', winner: first },
      };
    }
    case 'requires': {
      const missing = probe.all.filter((condition) => !probe.present.includes(condition));
      const allowed = missing.length === 0;
      if (allowed !== probe.allowed)
        return 'Allow the action only if every required condition is present.';
      const present = allowed
        ? probe.present.filter((id) => id !== probe.all[0])
        : [...probe.present, missing[0]!];
      return {
        kind,
        computed: { allowed, missing },
        contrast: { present, allowed: probe.all.every((id) => present.includes(id)) },
      };
    }
  }
}
