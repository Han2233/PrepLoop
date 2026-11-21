import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { comparisonFindingSchema } from '../../src/server/agents/reviewer/schema';
import { reviewInputSchema } from '../../src/server/domain/review-input';
import { idSchema } from '../schemas/case';
import { runManifestSchema, type RunManifest } from '../schemas/experiment';

export const reviewCondition = z.enum(['direct_llm', 'review_pipeline']);
export type Condition = z.infer<typeof reviewCondition>;
export const poolSchema = z.enum(['scratch', 'dev', 'formal']);
export type Pool = z.infer<typeof poolSchema>;
const identity = z.object({ caseId: idSchema, condition: reviewCondition });
const failure = identity.extend({ reason: z.string().min(1) });
const output = z.discriminatedUnion('status', [
  failure.extend({ status: z.literal('failed'), input: reviewInputSchema }),
  identity.extend({
    status: z.literal('succeeded'),
    input: reviewInputSchema,
    result: z
      .object({
        status: z.enum(['reviewed', 'no_candidate_answer']),
        findings: z.array(comparisonFindingSchema),
      })
      .catchall(z.json()),
  }),
]);
export type Output = z.infer<typeof output>;
const call = identity
  .extend({
    evalRunId: idSchema,
    invocationId: z.uuid(),
    attempt: z.int().positive(),
    status: z.enum(['succeeded', 'failed', 'cancelled']),
    purpose: z.string().min(1),
    provider: z.enum(['deepseek', 'fake']),
    requestedModel: z.string().min(1),
    promptRef: z.string().min(1),
    params: z.object({
      thinking: z.enum(['enabled', 'disabled']),
      reasoningEffort: z.string().optional(),
      maxTokens: z.int().positive(),
      responseFormat: z.literal('json_object'),
    }),
    latencyMs: z.int().nonnegative(),
    costUsd: z.number().nonnegative().nullable(),
    cacheHitInputTokens: z.int().nonnegative().nullable(),
    cacheMissInputTokens: z.int().nonnegative().nullable(),
    outputTokens: z.int().nonnegative().nullable(),
    reasoningTokens: z.int().nonnegative().nullable(),
    systemFingerprint: z.string().nullable(),
    responseModel: z.string().nullable(),
    calledAt: z.iso.datetime(),
  })
  .catchall(z.json());

export const pairKey = (row: { caseId: string; condition: Condition }) =>
  row.caseId + '/' + row.condition;

export function runDirectory(root: string, runId: string, formal: boolean) {
  idSchema.parse(runId);
  if (/^(formal|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(runId))
    throw new Error('该运行 ID 是保留目录名');
  return join(root, 'runs', ...(formal ? ['formal'] : []), runId);
}

// Each write publishes a whole file. This also prevents torn JSONL tails after termination.
export function publish(path: string, text: string) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, text, { flag: 'wx', flush: true });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
// Publish the new directory only after all four files exist.
export function initializeRun(dir: string, manifest: RunManifest) {
  const staging = join(dirname(dir), '.staging');
  mkdirSync(staging, { recursive: true });
  const temp = mkdtempSync(join(staging, 'run-'));
  try {
    for (const name of ['outputs', 'calls', 'failures']) publish(join(temp, name + '.jsonl'), '');
    saveJson(join(temp, 'manifest.json'), manifest);
    renameSync(temp, dir);
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
}
export function saveJson(path: string, value: unknown) {
  publish(path, JSON.stringify(value, null, 2) + '\n');
}
function readRows<S extends z.ZodType>(path: string, schema: S) {
  const text = readFileSync(path, 'utf8');
  return text
    .trimEnd()
    .split('\n')
    .filter(Boolean)
    .map((line) => schema.parse(JSON.parse(line)));
}
export function loadOutputs(dir: string) {
  return readRows(join(dir, 'outputs.jsonl'), output);
}
export function loadCalls(dir: string) {
  return readRows(join(dir, 'calls.jsonl'), call);
}
export function addRow(dir: string, file: 'outputs' | 'calls', row: unknown) {
  const path = join(dir, file + '.jsonl');
  const line = JSON.stringify(row);
  (file === 'calls' ? call : output).parse(JSON.parse(line));
  publish(path, readFileSync(path, 'utf8') + line + '\n');
}
export function rebuildFailures(dir: string, rows: Output[]) {
  publish(
    join(dir, 'failures.jsonl'),
    rows
      .filter((r) => r.status === 'failed')
      .map((r) => JSON.stringify(failure.parse(r)) + '\n')
      .join(''),
  );
}
export function manifestAt(dir: string) {
  return runManifestSchema.parse(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')));
}
export function replay(dir: string) {
  const manifest = manifestAt(dir);
  const outputs = loadOutputs(dir);
  const pairs = new Set<string>();
  for (const row of outputs) {
    if (
      !manifest.caseIds.includes(row.caseId) ||
      !manifest.conditions.includes(row.condition) ||
      pairs.has(pairKey(row))
    )
      throw new Error('输出中存在重复或计划以外的案例条件');
    pairs.add(pairKey(row));
  }
  const pending = manifest.caseIds.length * manifest.conditions.length - outputs.length;
  if (manifest.endedAt && pending && !manifest.affectedCaseIds?.length)
    throw new Error('运行已结束但缺少输出');
  return {
    manifest,
    outputs,
    summary: {
      succeeded: outputs.filter((r) => r.status === 'succeeded').length,
      failed: outputs.filter((r) => r.status === 'failed').length,
      pending,
      affectedCaseIds: manifest.affectedCaseIds ?? [],
    },
  };
}

// Each contender publishes its own unique token before looking for live writers. A dead
// process never owns the directory on resume. Removing a stale token cannot release a new one.
export async function withRunLock<T>(dir: string, work: () => Promise<T>) {
  const locks = join(dirname(dir), '.locks', basename(dir));
  mkdirSync(locks, { recursive: true });
  const name = process.pid + '-' + randomUUID();
  const path = join(locks, name);
  writeFileSync(path, '', { flag: 'wx' });
  try {
    for (const other of readdirSync(locks)) {
      if (other === name) continue;
      const pid = Number(other.split('-')[0]);
      try {
        process.kill(pid, 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
          rmSync(join(locks, other), { force: true });
          continue;
        }
        throw error;
      }
      if (existsSync(join(locks, other))) throw new Error('该运行已有进程正在写入');
    }
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}

export function validateBatchArtifacts(dir: string) {
  const { manifest, outputs } = replay(dir);
  const calls = loadCalls(dir);
  const seen = new Set<string>();
  for (const call of calls) {
    const key = call.invocationId + '/' + call.attempt;
    if (
      seen.has(key) ||
      call.evalRunId !== manifest.runId ||
      !manifest.caseIds.includes(call.caseId) ||
      !manifest.conditions.includes(call.condition) ||
      call.provider !== manifest.execution?.provider
    )
      throw new Error('调用记录与运行清单不一致');
    seen.add(key);
  }
  const failures = readRows(join(dir, 'failures.jsonl'), failure);
  if (
    manifest.endedAt &&
    !isDeepStrictEqual(
      failures,
      outputs.filter((r) => r.status === 'failed').map((r) => failure.parse(r)),
    )
  )
    throw new Error('失败记录与最终输出不一致');
}
