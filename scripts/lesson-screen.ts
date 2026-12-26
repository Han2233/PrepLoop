import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const version = z.enum(['baseline', 'candidate']);
const base = z.strictObject({
  input: z.string().regex(/^[a-f0-9]{64}$/),
  repetition: z.int().positive(),
  elapsedMs: z.number().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
});
const course = base.extend({ version, status: z.enum(['done', 'failed', 'timeout']) });
const audit = base.extend({
  author: version,
  reviewer: version,
  repetition: z.int().min(1).max(3),
  status: z.enum(['pass', 'revise', 'failed', 'timeout']),
});
const experiment = z.strictObject({ courses: z.array(course), audits: z.array(audit) });

function unique(keys: string[]) {
  if (new Set(keys).size !== keys.length) throw new Error('Overlapping trial identities.');
}
function timings(rows: z.infer<typeof base>[], published: z.infer<typeof base>[]) {
  const values = published.map((row) => row.elapsedMs).sort((a, b) => a - b);
  const knownCostUsd = rows.reduce((s, row) => s + (row.costUsd ?? 0), 0);
  const unpriced = rows.filter((row) => row.costUsd === null).length;
  const percentile = (p: number) => values[Math.ceil(p * values.length) - 1] ?? null;
  const mid = Math.floor(values.length / 2);
  return {
    attempts: rows.length,
    knownCostUsd,
    unpriced,
    unitCostUsd: values.length && !unpriced ? knownCostUsd / values.length : null,
    p50Ms: values.length ? (values[mid]! + values[values.length - 1 - mid]!) / 2 : null,
    p90Ms: percentile(0.9),
    p95Ms: percentile(0.95),
  };
}

export function lessonScreen(data: unknown) {
  const { courses, audits } = experiment.parse(data);
  unique(courses.map((t) => [t.input, t.repetition, t.version].join('/')));
  unique(audits.map((t) => [t.author, t.input, t.repetition, t.reviewer].join('/')));
  const completed = new Map<string, Set<string>>();
  function lessons(which: z.infer<typeof version>) {
    const rows = courses.filter((t) => t.version === which);
    const ok = rows.filter((t) => t.status === 'done');
    return {
      ...timings(rows, ok),
      delivered: ok.length,
      within180s: ok.filter((t) => t.elapsedMs <= 180000).length,
      within360s: ok.filter((t) => t.elapsedMs <= 360000).length,
    };
  }
  function reviews(which: z.infer<typeof version>) {
    const rows = audits.filter((t) => t.reviewer === which);
    const valid = rows.filter((t) => t.status === 'pass' || t.status === 'revise');
    const grouped = new Map<string, string[]>();
    for (const row of valid) {
      const key = row.author + '/' + row.input;
      const records = grouped.get(key) ?? [];
      records.push(row.status);
      grouped.set(key, records);
    }
    const full = [...grouped].filter(([, group]) => group.length === 3);
    completed.set(which, new Set(full.map(([key]) => key)));
    return {
      ...timings(rows, valid),
      valid: valid.length,
      passed: valid.filter((t) => t.status === 'pass').length,
      complete: full.length,
      disagreements: full.filter(([, group]) => new Set(group).size > 1).length,
    };
  }
  const stats = {
    courses: { baseline: lessons('baseline'), candidate: lessons('candidate') },
    audits: { baseline: reviews('baseline'), candidate: reviews('candidate') },
  };
  const pairedDrafts = [...completed.get('baseline')!].filter((key) =>
    completed.get('candidate')!.has(key),
  ).length;
  return { ...stats, pairedDrafts };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  readFile(process.argv[2] ?? '', 'utf8')
    .then((data) => console.info(JSON.stringify(lessonScreen(JSON.parse(data)), null, 2)))
    .catch(() => {
      console.error('无法读取实验。请检查匿名记录、重复编号或输入文件。');
      process.exitCode = 1;
    });
}
