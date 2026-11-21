import { reviewCondition, type Condition } from '../runners/records';
import { adjudicate, type Ballot, type Entry, type Key, type Rating } from './ballot';

function counts() {
  return {
    outputs: 0,
    tp: 0,
    fp: 0,
    fn: 0,
    noProblemOutputs: 0,
    adviceCount: 0,
    adviceSum: 0,
    insufficientCases: 0,
    unsupportedNegatives: 0,
    casesWithUnsupportedNegative: 0,
  };
}
type Counts = ReturnType<typeof counts>;
const ratio = (n: number, d: number) => (d ? n / d : null);

export function countOutput(entry: Entry, row: Rating): Counts {
  if (!row.reviewed || entry.failure) throw new Error('缺少可计分的反馈或人工评分');
  const problems = row.grades.filter((g) => entry.problemItems[g.item - 1]);
  const matches = new Set(problems.flatMap((g) => (g.matchedPoint ? [g.matchedPoint] : [])));
  const insufficient = entry.category === 'insufficient_context';
  const unsupportedNegatives = insufficient
    ? row.grades.filter((g) => g.unsupportedNegative).length
    : 0;
  return {
    outputs: 1,
    tp: matches.size,
    fp: problems.length - matches.size,
    fn: entry.targets.length - matches.size,
    noProblemOutputs: Number(problems.length === 0),
    adviceCount: problems.length,
    adviceSum: problems.reduce((s, g) => s + g.advice!, 0),
    insufficientCases: Number(insufficient),
    unsupportedNegatives,
    casesWithUnsupportedNegative: Number(unsupportedNegatives > 0),
  };
}
function add(total: Counts, increment: Counts) {
  for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += increment[key];
}
function measures(c: Counts) {
  return {
    precision: ratio(c.tp, c.tp + c.fp),
    recall: ratio(c.tp, c.tp + c.fn),
    meanAdvice: ratio(c.adviceSum, c.adviceCount),
    unsupportedPerInsufficientCase: ratio(c.unsupportedNegatives, c.insufficientCases),
  };
}
type Pair = Record<Condition, Counts>;
const zeroPair = (): Pair => ({ direct_llm: counts(), review_pipeline: counts() });
function addPair(total: Pair, part: Pair) {
  for (const condition of reviewCondition.options) add(total[condition], part[condition]);
}
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
function quantile(sorted: number[], p: number) {
  const offset = (sorted.length - 1) * p;
  const left = sorted[Math.floor(offset)]!;
  return left + (sorted[Math.ceil(offset)]! - left) * (offset % 1);
}

function describe(entries: { entry: Entry; counts: Counts }[], seed: number, draws: number) {
  const total = zeroPair();
  const groups = new Map<string, Pair>();
  for (const { entry, counts: increment } of entries) {
    const family = groups.get(entry.family) ?? zeroPair();
    add(family[entry.condition], increment);
    groups.set(entry.family, family);
    add(total[entry.condition], increment);
  }
  const estimates = (pair: Pair) => {
    const first = measures(pair.direct_llm),
      second = measures(pair.review_pipeline);
    return { first, second };
  };
  const { first, second } = estimates(total);
  const keys = Object.keys(first) as (keyof typeof first)[];
  const families = [...groups.keys()].sort().map((f) => groups.get(f)!);
  const samples = new Map(keys.map((k) => [k, [] as number[]]));
  const next = random(seed);
  for (let i = 0; families.length > 1 && i < draws; i++) {
    const sample = zeroPair();
    for (let j = 0; j < families.length; j++)
      addPair(sample, families[Math.floor(next() * families.length)]!);
    const { first: a, second: b } = estimates(sample);
    for (const k of keys) if (a[k] !== null && b[k] !== null) samples.get(k)!.push(b[k] - a[k]);
  }
  const differences = Object.fromEntries(
    keys.map((k) => {
      const sorted = samples.get(k)!.sort((a, b) => a - b);
      return [
        k,
        {
          estimate: first[k] === null || second[k] === null ? null : second[k] - first[k],
          interval95: sorted.length ? [quantile(sorted, 0.025), quantile(sorted, 0.975)] : null,
          validDraws: sorted.length,
        },
      ];
    }),
  );
  return {
    families: families.length,
    direct_llm: { ...total.direct_llm, ...first },
    review_pipeline: { ...total.review_pipeline, ...second },
    pairedDifference: differences,
  };
}

export function score(
  key: Key,
  primary: Ballot,
  secondary: Ballot,
  resolution?: Ballot,
  draws = 2000,
) {
  if (key.preview) throw new Error('练习参考未经裁决，不能汇总指标');
  const { agreement, ratings } = adjudicate(key, primary, secondary, resolution);
  const failures = key.rows
    .filter((e) => e.failure !== null)
    .map(({ caseId, condition, failure }) => ({ caseId, condition, reason: failure }));
  const excluded = new Set(failures.map((e) => e.caseId));
  const eligible = key.rows
    .filter((entry) => !excluded.has(entry.caseId))
    .map((entry) => {
      const row = ratings.get(entry.code)!;
      return { entry, counts: countOutput(entry, row) };
    });
  return {
    runId: key.runId,
    pool: key.pool,
    edition: key.edition,
    notes: [
      'null 表示不可计算。',
      '区间为按问题家族配对重采样的百分位区间；差值方向为完整流程减直接提示。',
      '反馈措辞或引用风格仍可能提示来源。',
    ],
    plannedCases: key.rows.length / 2,
    pairedCases: eligible.length / 2,
    excludedCases: [...excluded].sort(),
    failures,
    bootstrap: { seed: key.seed, draws, unit: 'questionFamily' },
    agreement,
    overall: describe(eligible, key.seed, draws),
    byRole: Object.fromEntries(
      [...new Set(key.rows.map((e) => e.role))].sort().map((role) => [
        role,
        describe(
          eligible.filter((r) => r.entry.role === role),
          key.seed,
          draws,
        ),
      ]),
    ),
  };
}
