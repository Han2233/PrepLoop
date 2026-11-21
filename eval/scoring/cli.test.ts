import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { readCases } from '../dataset';
import { readJson } from '../files';
import { addRow, initializeRun, reviewCondition } from '../runners/records';
import { caseInput } from '../runners/review';
import { digest, loadSettings } from '../runners/settings';
import { ballotSchema } from './ballot';

it('replays a saved scratch run and completes independent sheets through the CLI', async ({
  onTestFinished,
}) => {
  const repo = process.cwd(),
    root = await mkdtemp(join(tmpdir(), 'preploop-blind-'));
  onTestFinished(() => rm(root, { force: true, recursive: true }));
  const cmd = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx'),
        fileURLToPath(new URL('./cli.ts', import.meta.url)),
        ...args,
      ],
      { cwd: root, env: { ...process.env, TSX_TSCONFIG_PATH: join(repo, 'tsconfig.json') } },
    );
  const runtime = await loadSettings(repo);
  const [example] = await readCases(join(repo, 'eval/data/scratch'), 'dev');
  if (!example) throw new Error();
  const id = example.caseId;
  const write = async (path: string, data: unknown) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(data));
  };
  await cp(join(repo, 'content/roles'), join(root, 'content/roles'), { recursive: true });
  await write(join(root, 'eval/data/scratch/cases/dev', id + '.json'), {
    ...example,
    answerCategory: 'correct',
  });
  await write(join(root, 'eval/data/scratch/annotations/final', id + '.json'), {
    caseId: id,
    points: [],
  });
  const dir = join(root, 'eval/runs/cli-test'),
    q = caseInput(example, runtime);
  initializeRun(dir, {
    runId: 'cli-test',
    experimentId: 'review',
    frozenConfigId: null,
    gitCommit: runtime.settings.gitCommit,
    conditions: reviewCondition.options,
    caseIds: [id],
    seed: 1,
    startedAt: '2024-01-01T00:00:00Z',
    endedAt: '2024-01-01T00:01:00Z',
    execution: {
      pool: 'scratch',
      provider: 'fake',
      inputHash: digest([[id, q]]),
      settingsHash: digest({}),
      frozenHash: null,
    },
  });
  for (const condition of reviewCondition.options)
    addRow(dir, 'outputs', {
      caseId: id,
      condition,
      input: q,
      status: 'succeeded',
      result: {
        status: 'reviewed',
        findings: [{ issueType: 'insufficient_context', claim: 'fixture', suggestion: 'fixture' }],
      },
    });
  await cmd('export', 'cli-test', 'round', '--seed', '5');
  await expect(cmd('export', 'cli-test', 'round')).rejects.toThrow('材料包已存在');
  const base = join(root, '.data/blind/round');
  const saved: string[] = [];
  for (const assignment of ['primary', 'secondary']) {
    const path = join(base, assignment, '评分表.json'),
      sheet = await readJson(path, ballotSchema);
    for (const r of sheet.rows) {
      r.reviewed = true;
      r.grades[0] = {
        item: 1,
        matchedPoint: 0,
        advice: assignment === 'secondary' ? 1 : 0,
        unsupportedNegative: false,
      };
    }
    const filled = join(root, assignment + '.json');
    await write(filled, sheet);
    saved.push(filled);
  }
  const report = join(root, 'agreement.json'),
    resolution = join(root, 'resolution.json'),
    metrics = join(root, 'metrics.json');
  await cmd('compare', 'round', ...saved, '--out', report, '--template', resolution);
  expect(JSON.parse(await readFile(report, 'utf8')).differences).toHaveLength(2);
  const template = await readJson(resolution, ballotSchema);
  for (const row of template.rows) {
    expect(row.grades[0]!.advice).toBeNull();
    row.grades[0]!.advice = 1;
    row.reviewed = true;
  }
  await write(resolution, template);
  await cmd('score', 'round', ...saved, '--resolved', resolution, '--out', metrics);
  expect(JSON.parse(await readFile(metrics, 'utf8'))).toMatchObject({
    pairedCases: 1,
    overall: { direct_llm: { fp: 1, recall: null, meanAdvice: 1 } },
  });
}, 30000);
