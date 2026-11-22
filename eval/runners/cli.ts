import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { generateStructured } from '../../src/server/ai';
import { FakeLLM } from '../../src/server/ai/fake';
import { createModelAdapter } from '../../src/server/ai/model';
import { hasStandaloneDeepSeekKey } from '../../src/server/env';
import { readCases } from '../dataset';
import { readJson } from '../files';
import { idSchema, splitPlanSchema } from '../schemas/case';
import { checkFormalTextPlan } from '../split';
import { manifestAt, poolSchema, replay, reviewCondition, runDirectory } from './records';
import { runBatch } from './review';
import { loadSettings, verifyFreeze } from './settings';

const usage = `pnpm eval:run start <runId> [--pool scratch|dev|formal] [--condition both|direct_llm|review_pipeline] [--seed 42] [--live] [--freeze 实验ID]
pnpm eval:run resume <runId> [--formal] [--live]
pnpm eval:run replay <runId> [--formal] [--json]
pnpm eval:run settings`;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const root = process.cwd(),
    evalRoot = join(root, 'eval');
  if (!cmd || cmd === '--help') {
    console.info(usage);
    return;
  }
  if (cmd === 'settings' && !args.length) {
    console.info(JSON.stringify((await loadSettings(root)).settings, null, 2));
    return;
  }
  if (cmd !== 'start' && cmd !== 'resume' && cmd !== 'replay') throw new Error(usage);
  const common = { live: { type: 'boolean' }, formal: { type: 'boolean' } } as const;
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options:
      cmd === 'start'
        ? {
            live: common.live,
            pool: { type: 'string' },
            seed: { type: 'string' },
            condition: { type: 'string' },
            freeze: { type: 'string' },
          }
        : cmd === 'replay'
          ? { formal: common.formal, json: { type: 'boolean' } }
          : common,
  });
  if (positionals.length !== 1) throw new Error(usage);
  const runId = idSchema.parse(positionals[0]);
  const dir = runDirectory(
    evalRoot,
    runId,
    cmd === 'start' ? values.pool === 'formal' : Boolean(values.formal),
  );
  if (cmd === 'replay') {
    const saved = replay(dir);
    console.info(JSON.stringify(values.json ? saved : saved.summary, null, 2));
    return;
  }
  const saved = cmd === 'resume' ? manifestAt(dir) : undefined;
  if (saved && !saved.execution) throw new Error('此运行缺少续跑快照');
  const pool = poolSchema.parse(saved?.execution?.pool ?? values.pool ?? 'scratch');
  const provider = values.live ? 'deepseek' : 'fake';
  if (provider === 'deepseek' && !hasStandaloneDeepSeekKey())
    throw new Error('--live 需要在当前进程配置 AI_PROVIDER=deepseek 和 DEEPSEEK_API_KEY');
  if (pool === 'formal' && provider !== 'deepseek') throw new Error('正式运行需要 --live');
  const experiment = saved?.frozenConfigId ?? values.freeze;
  if (Boolean(experiment) !== (pool === 'formal'))
    throw new Error('仅正式运行需要 --freeze 实验ID');
  const seed = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(saved?.seed ?? values.seed ?? 42);
  const conditions = saved
    ? z.array(reviewCondition).parse(saved.conditions)
    : !values.condition || values.condition === 'both'
      ? reviewCondition.options
      : [reviewCondition.parse(values.condition)];
  const runtime = await loadSettings(root);
  const frozen = experiment
    ? await verifyFreeze(root, idSchema.parse(experiment), runtime)
    : undefined;
  if (frozen) runtime.settings = frozen.settings;
  const dataRoot = join(evalRoot, 'data', pool === 'scratch' ? 'scratch' : '');
  const cases = await readCases(dataRoot, pool === 'formal' ? 'test' : 'dev');
  if (pool === 'formal') {
    const plan = await readJson(join(dataRoot, 'splits.json'), splitPlanSchema);
    checkFormalTextPlan(plan);
    const assignments = new Map(
      plan.assignments.filter((r) => r.split === 'test').map((r) => [r.caseId, r]),
    );
    if (
      assignments.size !== cases.length ||
      cases.some((c) => {
        const r = assignments.get(c.caseId);
        return (
          !r ||
          r.roleId !== c.roleId ||
          r.questionFamily !== c.questionFamily ||
          r.projectScenario !== c.projectScenario
        );
      })
    )
      throw new Error('正式测试集与冻结划分不匹配');
  }
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  const result = await runBatch({
    dir,
    runId,
    cases,
    conditions,
    seed,
    pool,
    provider,
    runtime,
    frozen: frozen?.config,
    resume: cmd === 'resume',
    signal: stop.signal,
    generate:
      provider === 'deepseek'
        ? generateStructured
        : createModelAdapter(new FakeLLM(), runtime.settings.modelAlias).generateStructured,
  });
  console.info(JSON.stringify({ runId, ...result.summary }, null, 2));
  if (result.summary.failed || result.summary.pending) process.exitCode = 1;
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '评测运行失败');
  process.exitCode = 1;
});
