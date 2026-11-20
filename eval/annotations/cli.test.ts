import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { readJson } from '../files';
import { annotationSchema } from '../schemas/case';
import { createDemoAssets } from './demo';
import { sheetSchema } from './workbook';

const exec = promisify(execFile);
const fixtureRoot = fileURLToPath(new URL('../data/scratch/', import.meta.url));
const caseId = 'scratch-handoff-01';

it('exports, imports and renders two independent scratch submissions through the CLI', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-annotation-cli-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const examplePath = join('cases', 'dev', caseId + '.json');
  const target = join(root, 'eval', 'data', 'scratch', examplePath);
  await mkdir(dirname(target), { recursive: true });
  await cp(join(fixtureRoot, examplePath), target);
  const script = fileURLToPath(new URL('./cli.ts', import.meta.url));
  const cmd = (...args: string[]) =>
    exec(process.execPath, ['--import', import.meta.resolve('tsx'), script, ...args, '--scratch'], {
      cwd: root,
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: fileURLToPath(new URL('../../tsconfig.json', import.meta.url)),
      },
    });
  for (const annotator of ['demo-a', 'demo-b']) {
    const path = join(root, annotator + '.json');
    await cmd('export', annotator, path);
    const blank = await readJson(path, sheetSchema);
    expect(blank.cases[0]?.points).toBeNull();
    const fixture = await readJson(
      join(fixtureRoot, 'annotations/raw', annotator, caseId + '.json'),
      annotationSchema,
    );
    blank.cases[0]!.points = fixture.points;
    await writeFile(path, JSON.stringify(blank));
    expect((await cmd('import', annotator, path)).stdout).toContain('新增 1 份');
    expect((await cmd('import', annotator, path)).stdout).toContain('已有相同标注 1 份');
  }
  const html = join(root, 'report.html');
  const { stdout } = await cmd('report', 'demo-a', 'demo-b', '--html', html);
  expect(JSON.parse(stdout)).toMatchObject({
    pool: 'scratch',
    split: 'dev',
    compared: 4,
    agreed: 3,
    kappa: 0.5,
    oneSided: 1,
    differences: 2,
  });
  const page = await readFile(html, 'utf8');
  expect(page).toContain('75%');
  expect(page).toContain('0.500');
  expect(page).not.toContain('/templates/');
  expect(page).not.toContain('<script');
}, 20000);

it('exposes just the scratch report and blank single-reviewer downloads', async () => {
  const assets = await createDemoAssets(fixtureRoot);
  expect([...assets.keys()].sort()).toEqual([
    '/',
    '/report.json',
    '/templates/demo-a.json',
    '/templates/demo-b.json',
  ]);
  for (const annotatorId of ['demo-a', 'demo-b']) {
    const sheet = sheetSchema.parse(JSON.parse(assets.get('/templates/' + annotatorId + '.json')!));
    expect(sheet).toMatchObject({
      annotatorId,
      pool: 'scratch',
      cases: [{ caseId, points: null }],
    });
  }
  expect(assets.get('/')).toContain('查看一致的 3 个要点');
});
