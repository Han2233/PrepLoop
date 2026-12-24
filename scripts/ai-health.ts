import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { generationConfig, type LlmPurpose } from '../src/server/ai/config';
import type { CallErrorCode } from '../src/server/ai/types';

const configuredPurposes = Object.keys(generationConfig).sort() as LlmPurpose[];
const errorCodes = [
  'empty_content',
  'truncated',
  'invalid_json',
  'invalid_schema',
  'unexpected_finish',
  'invalid_response',
  'provider_error',
  'cancelled',
] as const satisfies readonly CallErrorCode[];
const count = z.int().nonnegative().nullish();
const provider = z.enum(['deepseek', 'fake']);
const log = z.object({
  calls: z.array(z.unknown()),
  provider: z.enum(['real', 'deepseek', 'fake']).optional(),
});
const record = z
  .object({
    purpose: z.enum(configuredPurposes),
    status: z.enum(['succeeded', 'failed', 'cancelled']),
    errorCode: z.enum(errorCodes).nullish(),
    attempt: z.int().positive(),
    latencyMs: z.int().nonnegative(),
    costUsd: z.number().nonnegative().nullish(),
    cacheHitInputTokens: count,
    cacheMissInputTokens: count,
    outputTokens: count,
    reasoningTokens: count,
    invocationId: z.string().trim().min(1).optional(),
    calledAt: z.iso.datetime({ offset: true }).optional(),
    provider: provider.optional(),
  })
  .refine(
    ({ status, errorCode }) =>
      !errorCode || (errorCode === 'cancelled' ? status === 'cancelled' : status === 'failed'),
  );
type Attempt = z.infer<typeof record>;

function summarize(rows: Attempt[]) {
  const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const percentile = (rank: number) => latencies[Math.ceil(rank * rows.length) - 1] ?? null;
  const tokens = {
    cacheHitInputTokens: 0,
    cacheMissInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
  };
  const unknownTokenCalls = { ...tokens };
  const errors: Partial<Record<CallErrorCode | 'unknown', number>> = {};
  const stats = {
    calls: rows.length,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    retries: 0,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    knownCostUsd: 0,
    unknownCostCalls: 0,
    errors,
    tokens,
    unknownTokenCalls,
  };
  let nanodollars = 0;
  for (const row of rows) {
    stats[row.status]++;
    if (row.attempt > 1) stats.retries++;
    if (row.status !== 'succeeded') {
      const reason = row.errorCode ?? 'unknown';
      errors[reason] = (errors[reason] ?? 0) + 1;
    }
    if (row.costUsd == null) stats.unknownCostCalls++;
    else nanodollars += Math.round(row.costUsd * 1e9);
    for (const field of Object.keys(tokens) as (keyof typeof tokens)[]) {
      const value = row[field];
      if (value == null) unknownTokenCalls[field]++;
      else tokens[field] += value;
    }
  }
  if (!Number.isSafeInteger(nanodollars) || !Object.values(tokens).every(Number.isSafeInteger))
    throw new Error('统计结果超出安全范围。');
  stats.knownCostUsd = nanodollars / 1e9;
  return stats;
}

function productPurpose(purpose: LlmPurpose) {
  return purpose !== 'smoke.json' && purpose !== 'review.direct_baseline';
}

async function loadTrial(path: string, index: number) {
  try {
    return log.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    throw new Error('第 ' + index + ' 份记录无法读取或缺少有效的 calls 数组。');
  }
}

/** A call is one recorded provider attempt. Latencies include unsuccessful attempts. */
export async function aiHealth(files: readonly string[]) {
  if (!files.length) throw new Error('至少传入一份试跑 JSON。');
  const rows: Attempt[] = [];
  const fingerprints = new Set<string>();
  const attempts = new Set<string>();
  const providers = new Set<string>();
  for (const [fileIndex, path] of files.entries()) {
    const trial = await loadTrial(path, fileIndex + 1);
    const fallback = trial.provider === 'real' ? 'deepseek' : trial.provider;
    const fingerprint = createHash('sha256');
    for (const [index, item] of trial.calls.entries()) {
      const parsed = record.safeParse(item);
      if (!parsed.success)
        throw new Error('第 ' + (fileIndex + 1) + ' 份记录的 calls[' + index + '] 格式错误。');
      const row = parsed.data;
      const source = row.provider ?? fallback ?? 'unknown';
      providers.add(source);
      if (providers.size > 1 || (fallback && fallback !== source))
        throw new Error('请分开统计混合来源的调用。');
      if (row.invocationId) {
        const key = row.invocationId + ':' + row.attempt;
        if (attempts.has(key)) throw new Error('重复的调用尝试。');
        attempts.add(key);
      }
      fingerprint.update(JSON.stringify(row));
      rows.push(row);
    }
    // Legacy logs omit invocation IDs. Reject a copied series rather than guessing which rows overlap.
    const digest = fingerprint.digest('hex');
    if (trial.calls.length && fingerprints.has(digest)) throw new Error('重复的调用记录文件。');
    fingerprints.add(digest);
  }
  const groups = Map.groupBy(rows, (r) => r.purpose);
  const coveredPurposes = configuredPurposes.filter((p) => groups.has(p));
  const uncoveredPurposes = configuredPurposes.filter((p) => !groups.has(p));
  const byPurpose = Object.fromEntries(coveredPurposes.map((p) => [p, summarize(groups.get(p)!)]));
  return {
    files: files.length,
    callsWithoutInvocationId: rows.length - attempts.size,
    provider: providers.values().next().value ?? 'unknown',
    total: summarize(rows),
    product: summarize(rows.filter((r) => productPurpose(r.purpose))),
    byPurpose,
    configuredPurposes,
    coveredPurposes,
    uncoveredPurposes,
    uncoveredProductPurposes: uncoveredPurposes.filter(productPurpose),
    withoutSuccess: coveredPurposes.filter((p) => !byPurpose[p]!.succeeded),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  aiHealth(process.argv.slice(2)).then(
    (result) => console.info(JSON.stringify(result, null, 2)),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : '统计失败。');
      process.exitCode = 1;
    },
  );
}
