import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const run = promisify(execFile);

it('checks the production catalog and exits unsuccessfully for missing sources and orphan roles', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-content-check-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const content = join(root, 'content');
  const shipped = join(process.cwd(), 'content');
  await cp(join(shipped, 'roles'), join(content, 'roles'), { recursive: true });
  const cards = join(content, 'knowledge-cards');
  await cp(join(shipped, 'examples', 'knowledge-cards'), cards, { recursive: true });
  const args = [
    '--import',
    import.meta.resolve('tsx'),
    fileURLToPath(new URL('./check-content.ts', import.meta.url)),
  ];
  const check = () => run(process.execPath, args, { cwd: root });
  expect((await check()).stdout).toContain('1 张正式知识卡片 / 3 个段落');

  const file = join(cards, 'backend', 'database', 'transaction-snapshots.md');
  const markdown = await readFile(file, 'utf8');
  await writeFile(file, markdown.replace(/^sourceUrl:.*\n/m, ''));
  await expect(check()).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining('sourceUrl'),
  });

  await writeFile(file, markdown);
  await mkdir(join(cards, 'undeclared'));
  await expect(check()).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining('undeclared'),
  });
}, 20000);
