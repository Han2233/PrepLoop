import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { ZodError } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { runDirectBaseline } from '../../src/server/agents/reviewer/direct-baseline';
import type { generateStructured } from '../../src/server/ai';
import type { CallContext } from '../../src/server/ai/call-record';
import { reviewInputSchema } from '../../src/server/domain/review-input';
import { runReview } from '../../src/server/pipelines/review';
import type { EvalCase } from '../schemas/case';
import { runManifestSchema, type FrozenConfig } from '../schemas/experiment';
import { checkpointed } from './checkpoint';
import {
  addRow,
  loadCalls,
  pairKey,
  initializeRun,
  rebuildFailures,
  replay,
  saveJson,
  withRunLock,
  type Condition,
  type Output,
  type Pool,
} from './records';
import { checkFrozen, digest, type Runtime } from './settings';

export function caseInput(example: EvalCase, runtime: Runtime) {
  const { caseId, roleId, input } = example;
  const content = runtime.catalog.get(roleId);
  if (!content) throw new Error('案例岗位未登记 ' + roleId);
  // The punctuation in our question ID cannot collide with an EvalCase context ID.
  const revisionId = caseId,
    question = 'current.question';
  return reviewInputSchema.parse({
    qaItemId: caseId,
    revisionId,
    roleId,
    roleConfigVersion: content.role.version,
    rubricVersion: content.role.rubricVersion,
    skillIds: [],
    resume: { id: 'resume', text: input.resume },
    jobDescription: { id: 'jd', text: input.jobDescription },
    questionUtteranceIds: [question],
    answerUtteranceIds: ['answer'],
    utterances: [
      ...input.context,
      { utteranceId: question, speakerRole: 'interviewer' as const, text: input.question },
      { utteranceId: 'answer', speakerRole: 'candidate' as const, text: input.answer },
    ].map((u) => ({ ...u, revisionId })),
  });
}

interface Options {
  dir: string;
  runId: string;
  pool: Pool;
  seed: number;
  conditions: Condition[];
  resume: boolean;
  cases: EvalCase[];
  runtime: Runtime;
  provider: 'fake' | 'deepseek';
  frozen?: FrozenConfig;
  generate: typeof generateStructured;
  signal?: AbortSignal;
}
export async function runBatch(options: Options) {
  const { dir, runId, seed, conditions, cases, runtime, pool, provider, frozen, generate } =
    options;
  if (
    (pool === 'formal') !== Boolean(frozen) ||
    (pool === 'formal' && (provider !== 'deepseek' || conditions.length !== 2))
  )
    throw new Error('正式运行需要冻结清单、真实模型和两组条件');
  if (frozen) checkFrozen(frozen, runtime.settings);
  const ordered = cases
    .map((c) => ({ id: c.caseId, order: digest([seed, c.caseId]) }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  const inputs = new Map(cases.map((c) => [c.caseId, caseInput(c, runtime)]));
  const plan = {
    runId,
    experimentId: frozen?.experimentId ?? 'review',
    frozenConfigId: frozen?.experimentId ?? null,
    gitCommit: runtime.settings.gitCommit,
    conditions,
    seed,
    caseIds: ordered.map((c) => c.id),
    execution: {
      pool,
      provider,
      inputHash: digest([...inputs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
      settingsHash: digest(runtime.settings),
      frozenHash: frozen ? digest(frozen) : null,
    },
  };
  const manifestFile = join(dir, 'manifest.json'),
    stageFile = join(dir, '.checkpoint');
  return withRunLock(dir, async () => {
    if (!options.resume) {
      if (existsSync(dir)) throw new Error('运行目录已存在，请使用 resume 或新的运行 ID');
      const manifest = runManifestSchema.parse({
        ...plan,
        startedAt: new Date().toISOString(),
        endedAt: null,
      });
      initializeRun(dir, manifest);
    }
    const { manifest, outputs } = replay(dir);
    for (const key of Object.keys(plan) as (keyof typeof plan)[])
      if (!isDeepStrictEqual(manifest[key], plan[key]))
        throw new Error('续跑配置或输入已变化：' + key);
    const done = new Set(outputs.map(pairKey));
    function saveOutput(row: Output) {
      addRow(dir, 'outputs', row);
      outputs.push(row);
      done.add(pairKey(row));
      if (row.status === 'failed') rebuildFailures(dir, outputs);
    }
    function stopDrift(caseId: string, condition: Condition): never {
      const key = pairKey({ caseId, condition });
      if (!done.has(key))
        saveOutput({
          caseId,
          condition,
          input: inputs.get(caseId)!,
          status: 'failed',
          reason: 'system_fingerprint_changed',
        });
      manifest.affectedCaseIds = [...new Set(outputs.map((r) => r.caseId))];
      manifest.endedAt ??= new Date().toISOString();
      saveJson(manifestFile, manifest);
      throw new Error('模型指纹与冻结清单不一致，已停止并标记受影响案例。请使用新冻结版本。');
    }
    const drift = (c: {
      status: string;
      responseModel: string | null;
      systemFingerprint: string | null;
    }) =>
      frozen &&
      (c.status === 'succeeded' || c.responseModel !== null || c.systemFingerprint !== null) &&
      c.systemFingerprint !== frozen.systemFingerprint;
    // Recover a stop even if power was lost just after its call was logged.
    const changed = loadCalls(dir).find(drift);
    if (manifest.affectedCaseIds?.length) throw new Error('模型指纹已变化，请使用新冻结版本');
    if (changed) {
      rebuildFailures(dir, outputs);
      stopDrift(changed.caseId, changed.condition);
    }
    if (manifest.endedAt) return replay(dir);
    rebuildFailures(dir, outputs);
    const reverseFirst = parseInt(digest([seed, 'first']).slice(0, 2), 16) % 2;
    for (const [index, { id: caseId }] of ordered.entries()) {
      const order = (index + reverseFirst) % 2 ? [...conditions].reverse() : conditions;
      for (const condition of order) {
        const key = pairKey({ caseId, condition });
        if (done.has(key)) continue;
        await setImmediate();
        if (options.signal?.aborted) return replay(dir);
        const input = inputs.get(caseId)!;
        const content = runtime.catalog.get(input.roleId)!;
        const ctx: CallContext = {
          evalRunId: runId,
          recordCall(row) {
            const call = { ...row, caseId, condition, calledAt: row.calledAt.toISOString() };
            addRow(dir, 'calls', call);
            if (drift(call)) stopDrift(caseId, condition);
          },
        };
        const stage = checkpointed(stageFile, key, generate);
        let row: Output;
        try {
          const result =
            condition === 'direct_llm'
              ? await runDirectBaseline(input, content.role, ctx, undefined, stage)
              : await runReview(input, content.role, content.cards, ctx, undefined, stage);
          row = { caseId, condition, input, status: 'succeeded', result };
        } catch (error) {
          if (
            manifest.affectedCaseIds ||
            error instanceof ZodError ||
            (error instanceof Error && 'syscall' in error)
          )
            throw error;
          row = {
            caseId,
            condition,
            input,
            status: 'failed',
            reason: error instanceof Error ? error.message : 'unknown_error',
          };
        }
        saveOutput(row);
        rmSync(stageFile, { force: true });
      }
    }
    manifest.endedAt = new Date().toISOString();
    saveJson(manifestFile, manifest);
    return replay(dir);
  });
}
