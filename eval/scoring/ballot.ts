import { z } from 'zod';
import { distinct, idSchema } from '../schemas/case';
import { poolSchema, reviewCondition } from '../runners/records';

const index = z.int().positive();

const grade = z.strictObject({
  item: index,
  matchedPoint: z.int().nonnegative().nullable(),
  advice: z.int().min(0).max(2).nullable(),
  unsupportedNegative: z.boolean().nullable(),
});
const ballotRow = z.strictObject({
  code: idSchema,
  reviewed: z.boolean(),
  grades: z.array(grade),
});
export const ballotSchema = z.strictObject({
  edition: z.hash('sha256'),
  assignment: z.enum(['primary', 'secondary', 'resolution']),
  rows: z.array(ballotRow),
});
export type Ballot = z.infer<typeof ballotSchema>;
export type Rating = Ballot['rows'][number];

export const keySchema = z.strictObject({
  version: z.literal(1),
  edition: z.hash('sha256'),
  runId: idSchema,
  pool: poolSchema,
  preview: z.boolean(),
  seed: z.int().min(0).max(0xffffffff),
  secondary: z.array(idSchema).refine(distinct),
  rows: z.array(
    z.strictObject({
      code: idSchema,
      caseId: idSchema,
      condition: reviewCondition,
      role: z.string(),
      family: z.string(),
      category: z
        .enum(['correct', 'partially_correct', 'factual_error', 'insufficient_context'])
        .nullable(),
      targets: z.array(index),
      problemItems: z.array(z.boolean()),
      failure: z.string().nullable(),
    }),
  ),
});
export type Key = z.infer<typeof keySchema>;
export type Entry = Key['rows'][number];

export function emptyBallot(
  edition: string,
  assignment: Ballot['assignment'],
  entries: Entry[],
): Ballot {
  return {
    edition,
    assignment,
    rows: entries.map(({ code, problemItems }) => ({
      code,
      reviewed: false,
      grades: problemItems.map((_, i) => ({
        item: i + 1,
        matchedPoint: null,
        advice: null,
        unsupportedNegative: null,
      })),
    })),
  };
}

export function completed(key: Key, ballot: Ballot, codes: string[]) {
  if (key.edition !== ballot.edition) throw new Error('评分表与本次导出不匹配');
  const rows = new Map(ballot.rows.map((r) => [r.code, r]));
  if (
    rows.size !== ballot.rows.length ||
    rows.size !== codes.length ||
    codes.some((id) => !rows.has(id))
  )
    throw new Error('评分表编号重复、缺失或超出分工');
  for (const entry of key.rows.filter((e) => rows.has(e.code))) {
    const row = rows.get(entry.code)!;
    if (!row.reviewed) throw new Error(row.code + ' 尚未确认');
    row.grades.sort((a, b) => a.item - b.item);
    if (row.grades.length !== entry.problemItems.length)
      throw new Error(row.code + ' 条目数量不符');
    row.grades.forEach((g, i) => {
      const issue = entry.problemItems[i];
      if (
        g.item !== i + 1 ||
        g.unsupportedNegative === null ||
        (issue
          ? g.matchedPoint === null ||
            (g.matchedPoint !== 0 && !entry.targets.includes(g.matchedPoint)) ||
            g.advice === null
          : g.matchedPoint !== null || g.advice !== null)
      )
        throw new Error(row.code + ' 第 ' + (i + 1) + ' 条评分缺失或不适用');
    });
  }
  return rows;
}

export function compareBallots(key: Key, primary: Ballot, secondary: Ballot) {
  if (primary.assignment !== 'primary' || secondary.assignment !== 'secondary')
    throw new Error('请选择两份独立分工的评分表');
  const first = completed(
    key,
    primary,
    key.rows.map((r) => r.code),
  );
  const second = completed(key, secondary, key.secondary);
  const differences: { code: string; field: string; primary: unknown; secondary: unknown }[] = [];
  let comparedFields = 0;
  for (const [code, b] of second) {
    const a = first.get(code)!;
    function check(field: string, left: unknown, right: unknown) {
      comparedFields++;
      if (JSON.stringify(left) !== JSON.stringify(right))
        differences.push({ code, field, primary: left, secondary: right });
    }
    a.grades.forEach((g, i) => {
      for (const field of ['matchedPoint', 'advice', 'unsupportedNegative'] as const)
        if (g[field] !== null) check(g.item + '.' + field, g[field], b.grades[i]![field]);
    });
  }
  const differingCodes = [...new Set(differences.map((d) => d.code))];
  return {
    overlapOutputs: second.size,
    agreedOutputs: second.size - differingCodes.length,
    comparedFields,
    agreedFields: comparedFields - differences.length,
    differingCodes,
    differences,
  };
}

// Only the disputed fields may be changed during human adjudication.
export function adjudicate(key: Key, primary: Ballot, secondary: Ballot, resolution?: Ballot) {
  const agreement = compareBallots(key, primary, secondary);
  if (agreement.differences.length && !resolution)
    throw new Error('有待人工裁决的分歧，请先运行 compare');
  if (resolution && resolution.assignment !== 'resolution') throw new Error('裁决表分工错误');
  const resolved = completed(
    key,
    resolution ?? { edition: key.edition, assignment: 'resolution', rows: [] },
    agreement.differingCodes,
  );
  for (const row of resolved.values()) {
    const original = primary.rows.find((r) => r.code === row.code)!;
    const allowed = new Set(
      agreement.differences.filter((d) => d.code === row.code).map((d) => d.field),
    );
    const unchanged = (key: string, a: unknown, b: unknown) => {
      if (!allowed.has(key) && JSON.stringify(a) !== JSON.stringify(b))
        throw new Error('裁决更改了已达成一致的字段 ' + row.code + '/' + key);
    };
    original.grades.forEach((g, i) => {
      for (const field of ['matchedPoint', 'advice', 'unsupportedNegative'] as const)
        unchanged(g.item + '.' + field, g[field], row.grades[i]![field]);
    });
  }
  return {
    agreement,
    ratings: new Map(primary.rows.map((r) => [r.code, resolved.get(r.code) ?? r])),
  };
}
