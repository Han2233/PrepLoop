import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { readJson } from '../files';
import { splitSchema } from '../schemas/case';
import { readReport } from './agreement';
import {
  createSheet,
  importSheet,
  jsonFile,
  readCases,
  sheetSchema,
  writeArtifact,
} from './workbook';

const usage = `pnpm eval:annotate export <标注者> <模板.json> [--scratch] [--split dev|test] [--case 案例ID]
pnpm eval:annotate import <标注者> <已填模板.json> [同上选项]
pnpm eval:annotate report <标注者甲> <标注者乙> [同上选项] [--html 报告.html]
pnpm eval:annotate demo [--port 7616]`;

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const data = join(process.cwd(), 'eval', 'data');
  if (command === '--help' || command === 'help') {
    console.info(usage);
    return;
  }
  if (command === 'demo') {
    const { values } = parseArgs({ args, options: { port: { type: 'string', default: '7616' } } });
    const port = z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.int().min(0).max(65535))
      .parse(values.port);
    const { serveDemo } = await import('./demo');
    await serveDemo(join(data, 'scratch'), port);
    return;
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      scratch: { type: 'boolean' },
      split: { type: 'string', default: 'dev' },
      case: { type: 'string' },
      html: { type: 'string' },
    },
  });
  const [first, second] = positionals;
  if (
    !first ||
    !second ||
    positionals.length !== 2 ||
    (values.html !== undefined && command !== 'report') ||
    !['export', 'import', 'report'].includes(command ?? '')
  )
    throw new Error(usage);
  const pool = values.scratch ? 'scratch' : 'formal';
  const root = pool === 'scratch' ? join(data, 'scratch') : data;
  const split = splitSchema.parse(values.split);
  const cases = await readCases(root, split, values.case);
  if (command === 'report') {
    const report = await readReport(root, first, second, cases);
    if (values.html) {
      const { renderReport } = await import('./report');
      await writeArtifact(process.cwd(), values.html, await renderReport({ report, pool, split }));
    }
    console.info(jsonFile({ pool, split, ...report }));
    return;
  }
  const blank = createSheet(pool, split, first, cases);
  if (command === 'export') {
    await writeArtifact(process.cwd(), second, jsonFile(blank));
    console.info('已导出 ' + cases.length + ' 个案例的独立空白模板：' + second);
  } else {
    const result = await importSheet(root, blank, await readJson(second, sheetSchema));
    console.info(
      '导入校验通过。新增 ' +
        result.created +
        ' 份原始标注，已有相同标注 ' +
        result.unchanged +
        ' 份。',
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '标注工具运行失败');
  process.exitCode = 1;
});
