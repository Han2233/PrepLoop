import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { createRoleConfigLoader } from '../../src/server/content/load-role-config';
import { jsonFile, writeArtifact, writeNewFile } from '../annotations/workbook';
import { readJson } from '../files';
import { replay, runDirectory, validateBatchArtifacts } from '../runners/records';
import { digest } from '../runners/settings';
import { annotationSchema, evalCaseSchema, idSchema } from '../schemas/case';
import { frozenConfigSchema } from '../schemas/experiment';
import { ballotSchema, compareBallots, keySchema } from './ballot';
import { exportBlind, type Reference } from './export';
import { score } from './metrics';

const root = process.cwd();
const bundles = join(root, '.data', 'blind');
const usage = `pnpm eval:score export <runId> <新材料包名> [--formal] [--seed 整数] [--preview] [--reference 练习标注者]
pnpm eval:score compare <材料包名> <主评分表> <复核表> [--out 分歧报告] [--template 裁决表]
pnpm eval:score score <材料包名> <主评分表> <复核表> [--resolved 裁决表] [--out 指标文件]`;
async function exportRun(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      formal: { type: 'boolean' },
      preview: { type: 'boolean' },
      reference: { type: 'string' },
      seed: { type: 'string' },
    },
  });
  if (positionals.length !== 2) throw new Error(usage);
  const [runId, name] = z.tuple([idSchema, idSchema]).parse(positionals);
  const destination = join(bundles, name);
  if (existsSync(destination)) throw new Error('材料包已存在，请使用新名称');
  const dir = runDirectory(join(root, 'eval'), runId, !!values.formal);
  validateBatchArtifacts(dir);
  const { manifest: m, outputs, summary } = replay(dir);
  if (
    m.runId !== runId ||
    !m.execution ||
    !m.endedAt ||
    summary.pending ||
    summary.affectedCaseIds.length ||
    (m.execution.pool === 'formal') !== !!values.formal
  )
    throw new Error('运行未完成、指纹有变化或清单不匹配');
  const pool = m.execution.pool,
    preview = !!values.preview;
  if ((preview && pool !== 'scratch') || (values.reference && !preview))
    throw new Error('未经裁决的参考仅限 scratch 预览');
  const seed = z.coerce
    .number()
    .int()
    .min(0)
    .max(0xffffffff)
    .parse(values.seed ?? randomInt(0x100000000));
  const inputs = new Map(outputs.map((r) => [r.caseId, r.input]));
  if (
    digest([...inputs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) !==
      m.execution.inputHash ||
    outputs.some((r) => digest(r.input) !== digest(inputs.get(r.caseId)))
  )
    throw new Error('两组输入不一致或不符合运行时的快照哈希');
  let secondary = m.caseIds.slice(0, 10),
    freezeCommit: string | undefined;
  function fromGit<T extends z.ZodType>(rev: string, path: string, schema: T) {
    return schema.parse(
      JSON.parse(execFileSync('git', ['show', rev + ':' + path], { cwd: root, encoding: 'utf8' })),
    );
  }
  if (values.formal) {
    const experiment = idSchema.parse(m.frozenConfigId);
    const config = fromGit(
      'refs/tags/freeze/' + experiment,
      'eval/frozen/' + experiment + '.json',
      frozenConfigSchema,
    );
    if (
      config.experimentId !== experiment ||
      config.gitCommit !== m.gitCommit ||
      digest(config) !== m.execution.frozenHash
    )
      throw new Error('运行与冻结清单不匹配');
    secondary = config.subsets.secondReviewerCaseIds;
    freezeCommit = config.gitCommit;
  }
  const dataPath = pool === 'scratch' ? 'eval/data/scratch' : 'eval/data';
  const load = <T extends z.ZodType>(path: string, schema: T) =>
    freezeCommit ? fromGit(freezeCommit, path, schema) : readJson(join(root, path), schema);
  const loadRole = createRoleConfigLoader(join(root, 'content', 'roles'));
  const references = new Map<string, Reference>();
  for (const id of m.caseIds) {
    const example = await load(
      dataPath + '/cases/' + (pool === 'formal' ? 'test' : 'dev') + '/' + id + '.json',
      evalCaseSchema,
    );
    const reference = values.reference ? 'raw/' + idSchema.parse(values.reference) : 'final';
    const path = dataPath + '/annotations/' + reference + '/' + id + '.json';
    const annotation =
      preview && !existsSync(join(root, path)) ? undefined : await load(path, annotationSchema);
    if (values.reference && annotation && annotation.annotatorId !== values.reference)
      throw new Error('参考标注者不匹配');
    references.set(id, { example, annotation, roleName: (await loadRole(example.roleId)).name });
  }
  const packet = exportBlind({
    runId,
    pool,
    preview,
    seed,
    outputs,
    references,
    secondaryCases: secondary,
  });
  await mkdir(bundles, { recursive: true });
  const temp = await mkdtemp(join(bundles, '.export-'));
  try {
    for (const who of ['primary', 'secondary'] as const) {
      await writeNewFile(join(temp, who, '盲评材料.md'), packet[who].markdown);
      await writeNewFile(join(temp, who, '评分表.json'), jsonFile(packet[who].ballot));
    }
    await writeNewFile(join(temp, 'organizer', 'key.json'), jsonFile(packet.key));
    await rename(temp, destination);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.info(destination);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || args.includes('--help')) {
    console.info(usage);
    return;
  }
  if (cmd === 'export') return exportRun(args);
  if (cmd !== 'compare' && cmd !== 'score') throw new Error(usage);
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      resolved: { type: 'string' },
      template: { type: 'string' },
    },
  });
  if (
    (values.resolved && cmd !== 'score') ||
    (values.template && cmd !== 'compare') ||
    positionals.length !== 3
  )
    throw new Error(usage);
  const [name, a, b] = positionals as [string, string, string];
  const key = await readJson(
    join(bundles, idSchema.parse(name), 'organizer', 'key.json'),
    keySchema,
  );
  const primary = await readJson(a, ballotSchema),
    secondary = await readJson(b, ballotSchema);
  let result: unknown;
  if (cmd === 'compare') {
    const agreement = compareBallots(key, primary, secondary);
    result = agreement;
    if (values.template) {
      const rows = primary.rows
        .filter((r) => agreement.differingCodes.includes(r.code))
        .map((r) => ({ ...r, reviewed: false }));
      for (const diff of agreement.differences) {
        const row = rows.find((r) => r.code === diff.code)!;
        const [item, field] = diff.field.split('.');
        const grade = row.grades.find((g) => g.item === Number(item))!;
        if (field === 'matchedPoint' || field === 'advice' || field === 'unsupportedNegative')
          grade[field] = null;
      }
      await writeArtifact(
        root,
        values.template,
        jsonFile({ edition: key.edition, assignment: 'resolution', rows }),
      );
    }
  } else
    result = score(
      key,
      primary,
      secondary,
      values.resolved ? await readJson(values.resolved, ballotSchema) : undefined,
    );
  if (values.out) await writeArtifact(root, values.out, jsonFile(result));
  else console.info(jsonFile(result));
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '评测操作失败');
  process.exitCode = 1;
});
