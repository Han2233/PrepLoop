import { join } from 'node:path';
import type { Dataset } from './dataset';
import { validateBatchArtifacts } from './runners/records';
import { listFiles, readJson } from './files';
import { frozenConfigSchema, runManifestSchema, type FrozenConfig } from './schemas/experiment';

export async function validateExperiments(root: string, formal: Dataset, scratch: Dataset) {
  const frozen = new Map<string, FrozenConfig>();
  for (const file of await listFiles(join(root, 'frozen'))) {
    if (!file.endsWith('.json')) continue;
    const config = await readJson(join(root, 'frozen', file), frozenConfigSchema);
    if (file !== config.experimentId + '.json')
      throw new Error('冻结清单文件名与实验 ID 不一致 ' + file);
    if (!formal.plan) throw new Error(file + ' — 正式冻结需先确认 splits.json');
    for (const id of [...config.subsets.learningCaseIds, ...config.subsets.secondReviewerCaseIds]) {
      if (formal.cases.get(id)?.split !== 'test')
        throw new Error(file + ' — 子集引用未知测试案例 ' + id);
    }
    for (const id of config.subsets.followUpScenarioIds) {
      const sheet = formal.facts.get(id);
      if (!sheet || formal.cases.get(sheet.caseId)?.split !== 'test')
        throw new Error(file + ' — 子集引用未知测试场景 ' + id);
    }
    frozen.set(config.experimentId, config);
  }
  const files = await listFiles(join(root, 'runs'), (path) =>
    /^(?:formal\/)?\.(?:locks|staging)$/.test(path),
  );
  const manifests = new Set(files.filter((file) => file.endsWith('/manifest.json')));
  for (const file of files) {
    if (file.endsWith('.json') && !manifests.has(file))
      throw new Error('运行目录中的 JSON 文件缺少对应格式 ' + file);
    if (!file.startsWith('formal/') || !/\.(?:json|jsonl)$/.test(file)) continue;
    const [, runId] = file.split('/');
    if (!manifests.has('formal/' + runId + '/manifest.json'))
      throw new Error('正式运行缺少 manifest.json ' + runId);
  }
  for (const file of manifests) {
    const manifest = await readJson(join(root, 'runs', file), runManifestSchema);
    const official = file.startsWith('formal/');
    if (file !== (official ? 'formal/' : '') + manifest.runId + '/manifest.json')
      throw new Error(file + ' — 目录与运行 ID 不一致');
    const config =
      manifest.frozenConfigId === null ? undefined : frozen.get(manifest.frozenConfigId);
    if (
      (official || manifest.frozenConfigId !== null) &&
      (!config ||
        config.experimentId !== manifest.experimentId ||
        config.gitCommit !== manifest.gitCommit)
    ) {
      throw new Error(file + ' — 运行与冻结清单不一致');
    }
    if (manifest.execution) {
      if (official !== (manifest.execution.pool === 'formal'))
        throw new Error('运行目录与数据集不一致');
      validateBatchArtifacts(join(root, 'runs', official ? 'formal' : '', manifest.runId));
    }
    for (const id of manifest.caseIds) {
      const entry = formal.cases.get(id);
      const pool = manifest.execution?.pool;
      const accepted = official
        ? entry?.split === 'test'
        : pool === 'dev'
          ? entry?.split === 'dev'
          : pool === 'scratch'
            ? scratch.cases.get(id)?.split === 'dev'
            : Boolean(entry || scratch.cases.has(id));
      if (!accepted) {
        throw new Error(file + ' — 运行引用了无效案例 ' + id);
      }
    }
  }
  return { frozen: frozen.size, manifests: manifests.size };
}
