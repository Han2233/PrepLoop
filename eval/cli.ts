import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { listRoleIds } from '../src/server/content/load-role-config';
import { loadDataset } from './dataset';
import { readJson } from './files';
import { detectOverlaps, overlapLength, productTexts, protectedTexts } from './leakage';
import { caseIndexSchema, evalCaseSchema } from './schemas/case';
import { proposeSplit, textExperimentQuotas } from './split';
import { validateExperiments } from './validate-experiments';

function reportOverlaps(result: Awaited<ReturnType<typeof detectOverlaps>>) {
  console.info(
    `参与长片段比对的字段 ${result.comparableFields} 个，扫描文件 ${result.scannedFiles} 份，重叠 ${result.matches.length} 处。`,
  );
  for (const match of result.matches)
    console.error(
      match.path + ':' + match.line + ' — ' + match.source + '（连续 ' + overlapLength + ' 字符）',
    );
  if (result.matches.length) process.exitCode = 1;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const root = process.cwd();
  const evalRoot = join(root, 'eval');
  const dataRoot = join(evalRoot, 'data');
  if (command === 'split') {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        seed: { type: 'string', default: '7607' },
        'dev-per-role': { type: 'string', default: String(textExperimentQuotas.devPerRole) },
        'test-per-role': { type: 'string', default: String(textExperimentQuotas.testPerRole) },
      },
    });
    if (positionals.length !== 1)
      throw new Error(
        '用法：pnpm eval:split <分组索引.json> [--seed 数字] [--dev-per-role 数量] [--test-per-role 数量]',
      );
    const rows = await readJson(positionals[0]!, caseIndexSchema);
    const plan = proposeSplit(rows, {
      seed: Number(values.seed),
      devPerRole: Number(values['dev-per-role']),
      testPerRole: Number(values['test-per-role']),
    });
    console.info(JSON.stringify(plan, null, 2));
    return;
  }
  if (command === 'leakage' && args.length === 1 && args[0] === '--demo') {
    const example = await readJson(
      join(dataRoot, 'scratch/cases/dev/scratch-format-01.json'),
      evalCaseSchema,
    );
    console.info('演示使用 scratch 占位回答，在内存中模拟写入产品卡片。');
    reportOverlaps(
      await detectOverlaps(
        [{ ref: example.caseId + '/answer', text: example.input.answer }],
        [{ path: '演示/content/demo-card.md', text: '# 演示\n\n' + example.input.answer }],
      ),
    );
    return;
  }
  if (args.length || (command !== 'validate' && command !== 'leakage'))
    throw new Error('支持 eval:validate、eval:split 和 eval:leakage [--demo]');
  const formal = await loadDataset(dataRoot);
  if (command === 'validate') {
    const scratch = await loadDataset(join(dataRoot, 'scratch'), true);
    for (const id of scratch.cases.keys()) {
      if (formal.cases.has(id)) throw new Error('正式案例与 scratch 案例 ID 重复 ' + id);
    }
    const roles = new Set(await listRoleIds(join(root, 'content/roles')));
    for (const { data } of [...formal.cases.values(), ...scratch.cases.values()]) {
      if (!roles.has(data.roleId)) throw new Error(data.caseId + ' — 未登记岗位 ' + data.roleId);
    }
    const records = await validateExperiments(evalRoot, formal, scratch);
    console.info(
      `正式案例 ${formal.cases.size} 个，标注 ${formal.annotations.length} 份，隐藏事实单 ${formal.facts.size} 份，冻结清单 ${records.frozen} 份，运行记录 ${records.manifests} 份。`,
    );
    const status = formal.plan ? '已校验。' : '尚未提供。';
    console.info(`scratch 调试案例 ${scratch.cases.size} 个，单独校验。正式划分清单${status}`);
  }
  reportOverlaps(await detectOverlaps(protectedTexts(formal), productTexts(root)));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '评测校验失败');
  process.exitCode = 1;
});
