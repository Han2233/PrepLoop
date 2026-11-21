import { z } from 'zod';
import { trialSegment } from '../../src/server/speech/trial';

const turn = z
  .object({ speaker: z.string().min(1), startMs: z.int().nonnegative(), endMs: z.int().positive() })
  .refine((r) => r.endMs > r.startMs);
const reference = z
  .object({
    terms: z.array(z.array(z.string().trim().min(1)).min(1)),
    turns: z.array(turn).min(1),
  })
  .refine(
    (r) => new Set(r.turns.map((t) => t.speaker)).size === 2,
    'Expected two reference speakers',
  );
// Chinese ASR engines differ on inserting spaces at Han/Latin boundaries.
const normalized = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<=\p{Script=Han})\s+(?=[a-z0-9])|(?<=[a-z0-9])\s+(?=\p{Script=Han})/gu, '');
function termPattern(alias: string) {
  const words = normalized(alias)
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const term = words.join('\\s*');
  return new RegExp(
    (/^[a-z0-9]/.test(term) ? '(?<![a-z0-9])' : '') +
      term +
      (/[a-z0-9]$/.test(term) ? '(?![a-z0-9])' : ''),
  );
}

export function compareTrial(gold: unknown, output: unknown) {
  const { terms, turns } = reference.parse(gold);
  const segments = z.array(trialSegment).parse(output);
  const text = normalized(segments.map((s) => s.text).join(' '));
  const termHits = terms.map((aliases) => ({
    term: aliases[0]!,
    found: aliases.some((a) => termPattern(a).test(text)),
  }));
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const labels = [...new Set(segments.flatMap((s) => (s.speaker === null ? [] : [s.speaker])))];
  // Include an unassigned slot when only one (or zero) speaker labels was returned.
  const choices: (string | null)[] = [...labels, null];
  const winners = turns.map((t) => {
    const coverages = labels
      .map((label) => {
        const spans = segments
          .flatMap((s) =>
            s.speaker === label && s.startMs !== null && s.endMs !== null
              ? [[Math.max(t.startMs, s.startMs), Math.min(t.endMs, s.endMs)] as const]
              : [],
          )
          .filter(([start, end]) => end > start)
          .sort((a, b) => a[0] - b[0]);
        let covered = 0,
          until = t.startMs;
        for (const [start, end] of spans) {
          covered += Math.max(0, end - Math.max(start, until));
          until = Math.max(until, end);
        }
        return { label, covered };
      })
      .sort((a, b) => b.covered - a.covered);
    const first = coverages[0];
    return first &&
      first.covered > (t.endMs - t.startMs) / 2 &&
      first.covered !== coverages[1]?.covered
      ? first.label
      : null;
  });
  let correct = 0;
  for (const a of choices)
    for (const b of choices) {
      if (a !== null && a === b) continue;
      const n = turns.filter(
        (t, i) => winners[i] !== null && winners[i] === (t.speaker === speakers[0] ? a : b),
      ).length;
      correct = Math.max(correct, n);
    }
  return {
    termsFound: termHits.filter((t) => t.found).length,
    termsExpected: terms.length,
    termHits,
    turnsCorrect: correct,
    turnsTotal: turns.length,
    turnsWithoutUniqueLabel: winners.filter((s) => s === null).length,
    distinctSpeakers: labels.length,
    segments: segments.length,
    segmentsWithTime: segments.filter((s) => s.startMs !== null).length,
  };
}
