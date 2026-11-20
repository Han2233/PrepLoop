import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { retrievePassages } from '../src/server/retrieval/search-knowledge-cards';

async function main() {
  const { values, positionals } = parseArgs({
    options: { example: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true,
  });
  const [roleId, query, ...skillIds] = positionals;
  const usage = '用法：pnpm content:search [--example] <岗位 ID> "<查询文字>" [技能 ID ...]';
  if (values.help) {
    console.info(usage);
    return;
  }
  if (!roleId || query === undefined) throw new Error(usage);
  const root = values.example
    ? join(process.cwd(), 'content', 'examples', 'knowledge-cards')
    : undefined;
  const snapshot = await retrievePassages(roleId, { query, skillIds }, root);
  console.info(JSON.stringify(snapshot, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '知识卡片检索失败');
  process.exitCode = 1;
});
