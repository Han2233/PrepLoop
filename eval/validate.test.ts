import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import scratch from './data/scratch/cases/dev/scratch-format-01.json';
import { loadDataset } from './dataset';

const exec = promisify(execFile);
const disk = it.extend('root', async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-eval-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return root;
});

async function put(root: string, path: string, value: unknown) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value));
}

disk(
  'validates raw annotator identity, case references, exact offsets and candidate authorship',
  async ({ root }) => {
    const context = [
      { utteranceId: 'prior', speakerRole: 'candidate', text: '  𠀀标记' },
      { utteranceId: 'ask', speakerRole: 'interviewer', text: '同一文字' },
    ];
    const data = { ...scratch, caseId: 'fixture', input: { ...scratch.input, context } };
    await put(root, 'cases/test/fixture.json', data);
    const path = 'annotations/raw/one/fixture.json';
    const span = { utteranceId: 'prior', charStart: 2, charEnd: 4, quote: '𠀀' };
    const make = (evidence: typeof span) => ({
      caseId: 'fixture',
      annotatorId: 'one',
      points: [{ pointId: 'p', expectedPoint: '占位', judgeable: true, evidence: [evidence] }],
    });
    await put(root, path, make(span));
    expect((await loadDataset(root)).annotations).toHaveLength(1);
    for (const wrong of [
      { ...span, charStart: 1, charEnd: 3 },
      { utteranceId: 'ask', charStart: 0, charEnd: 2, quote: '同一' },
      { utteranceId: 'answer', charStart: 90, charEnd: 91, quote: '标' },
    ]) {
      await put(root, path, make(wrong));
      await expect(loadDataset(root)).rejects.toThrow('无法在候选人原话中定位');
    }
    await put(root, path, { ...make(span), annotatorId: 'two' });
    await expect(loadDataset(root)).rejects.toThrow('标注者 ID 不一致');
    await rm(join(root, 'annotations'), { recursive: true });
    await put(root, 'hidden-facts/s.json', {
      scenarioId: 's',
      caseId: 'absent',
      unclearPoints: ['占位'],
      facts: [{ factId: 'f', text: '占位' }],
    });
    await expect(loadDataset(root)).rejects.toThrow('找不到案例 absent');
  },
);

disk('checks folder and plan membership even before a formal freeze', async ({ root }) => {
  await put(root, 'cases/dev/fixture.json', { ...scratch, caseId: 'other' });
  await expect(loadDataset(root)).rejects.toThrow('文件名与案例 ID 不一致');
  const data = { ...scratch, caseId: 'fixture' };
  await put(root, 'cases/dev/fixture.json', data);
  await put(root, 'cases/test/next.json', { ...data, caseId: 'next' });
  await expect(loadDataset(root)).rejects.toThrow('跨集合');
  await rm(join(root, 'cases/test'), { recursive: true });
  const assignment = {
    caseId: data.caseId,
    roleId: data.roleId,
    questionFamily: data.questionFamily,
    projectScenario: data.projectScenario,
    split: 'dev',
  };
  const plan = { seed: 1, devPerRole: 1, testPerRole: 0, assignments: [assignment] };
  await put(root, 'splits.json', plan);
  expect((await loadDataset(root, true)).plan).toEqual(plan);
  await expect(loadDataset(root)).rejects.toThrow('各 10 个开发');
  await put(root, 'splits.json', {
    ...plan,
    assignments: [{ ...assignment, projectScenario: 'changed' }],
  });
  await expect(loadDataset(root, true)).rejects.toThrow('splits.json 与案例不一致');
});

disk(
  'the actual CI command reports a copied middle fragment, exits 1, and passes once it is removed',
  async ({ root }) => {
    for (const id of ['backend', 'ai_app'])
      await mkdir(join(root, 'content', 'roles', id), { recursive: true });
    const path = 'eval/data/cases/test/held.json';
    const data = { ...scratch, caseId: 'held' };
    await put(root, path, data);
    const sourceFile = join(root, path);
    const before = await readFile(sourceFile);
    const args = [
      '--import',
      import.meta.resolve('tsx'),
      fileURLToPath(new URL('./cli.ts', import.meta.url)),
      'validate',
    ];
    const check = () => exec(process.execPath, args, { cwd: root });
    expect((await check()).stdout).toContain('重叠 0 处');
    const copy = [...data.input.answer].slice(3, 35).join('');
    for (const target of [
      'content/knowledge-cards/demo.md',
      'src/server/agents/demo/prompts.ts',
      'scripts/seed-demo.ts',
    ]) {
      const file = join(root, target);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, '标题\n\n' + copy.slice(0, 10) + ' \n' + copy.slice(10));
      const failed = await check().then(
        () => undefined,
        (error: { code: number; stderr: string }) => error,
      );
      expect(failed?.code).toBe(1);
      expect(failed?.stderr).toContain(target + ':3');
      expect(failed?.stderr).not.toContain(copy);
      await rm(file);
    }
    expect((await check()).stdout).toContain('重叠 0 处');
    expect(await readFile(sourceFile)).toEqual(before);
  },
  20000,
);

disk(
  'rejects an orphan result without writing or creating a formal manifest',
  async ({ root }) => {
    for (const id of ['backend', 'ai_app'])
      await mkdir(join(root, 'content/roles', id), { recursive: true });
    const output = 'eval/runs/formal/fake/outputs.jsonl';
    await put(root, output, {});
    const args = [
      '--import',
      import.meta.resolve('tsx'),
      fileURLToPath(new URL('./cli.ts', import.meta.url)),
      'validate',
    ];
    await expect(exec(process.execPath, args, { cwd: root })).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining('缺少 manifest.json'),
    });
    await expect(
      readFile(join(root, 'eval/runs/formal/fake/manifest.json')),
    ).rejects.toHaveProperty('code', 'ENOENT');
  },
  15000,
);

disk(
  'the split command uses only grouping metadata and prints a proposal without writing a split file',
  async ({ root }) => {
    const index = [
      { caseId: 'first', roleId: 'backend', questionFamily: 'one', projectScenario: 'a' },
      { caseId: 'second', roleId: 'backend', questionFamily: 'two', projectScenario: 'b' },
    ];
    await put(root, 'index.json', index);
    const args = [
      '--import',
      import.meta.resolve('tsx'),
      fileURLToPath(new URL('./cli.ts', import.meta.url)),
      'split',
      'index.json',
      '--seed',
      '7607',
      '--dev-per-role',
      '1',
      '--test-per-role',
      '1',
    ];
    const invoke = () => exec(process.execPath, args, { cwd: root });
    const result = (await invoke()).stdout;
    expect(JSON.parse(result).assignments).toHaveLength(2);
    await put(root, 'index.json', [...index].reverse());
    expect((await invoke()).stdout).toBe(result);
    await put(root, 'index.json', [{ ...index[0], answerCategory: 'correct' }, index[1]]);
    await expect(invoke()).rejects.toHaveProperty('code', 1);
    await expect(readFile(join(root, 'eval/data/splits.json'))).rejects.toHaveProperty(
      'code',
      'ENOENT',
    );
  },
  15000,
);

disk(
  'validates product smoke inputs only in scratch and excludes them from experiment counts',
  async ({ root }) => {
    const filename = 'review-calibration.json';
    const row = {
      id: 'demo',
      role: '测试岗位',
      topic: '边界',
      criterion: '能说明边界',
      question: '边界在哪？',
      answer: '这里。',
      prior: null,
    };
    await put(root, filename, [row]);
    expect((await loadDataset(root, true)).cases.size).toBe(0);
    await expect(loadDataset(root)).rejects.toThrow('未识别的位置');
    await put(root, filename, [row, row]);
    await expect(loadDataset(root, true)).rejects.toThrow('重复');
  },
);
