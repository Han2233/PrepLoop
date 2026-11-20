import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import scratch from '../data/scratch/cases/dev/scratch-handoff-01.json';
import { evalCaseSchema } from '../schemas/case';
import {
  createSheet,
  importSheet,
  readCases,
  readRaw,
  writeArtifact,
  writeNewFile,
} from './workbook';

const source = evalCaseSchema.parse({ ...scratch, answerCategory: 'correct' });
const second = { ...source, caseId: 'scratch-second' };
const blank = createSheet('scratch', 'dev', 'alice', [source, second]);
function completed() {
  return {
    ...blank,
    cases: blank.cases.map((row) => ({
      ...row,
      points: [
        {
          pointId: 'first',
          expectedPoint: '文字定位练习',
          judgeable: true,
          evidence: [{ utteranceId: 'answer', charStart: 0, charEnd: 1, quote: '我' }],
        },
      ],
    })),
  };
}
const disk = it.extend('root', async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), 'preploop-annotation-test-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  return root;
});

disk(
  'keeps exported case material outside served files and canonical records',
  async ({ root }) => {
    await mkdir(join(root, 'public'));
    await symlink(join(root, 'public'), join(root, 'shortcut'), 'junction');
    for (const target of [
      'public/example.json',
      'shortcut/nested/example.json',
      'eval/data/cases/dev/new.json',
      'src/report.html',
    ]) {
      await expect(writeArtifact(root, target, 'fixture')).rejects.toThrow('模板与报告');
    }
    await writeArtifact(root, '.data/private/report.html', 'local');
    expect(await readFile(join(root, '.data/private/report.html'), 'utf8')).toBe('local');
  },
);

disk('exports only the public input into independent, blank worksheets', async ({ root }) => {
  await writeNewFile(join(root, 'cases/dev', source.caseId + '.json'), JSON.stringify(source));
  await writeNewFile(join(root, 'annotations/final/broken.json'), 'not readable as an annotation');
  const cases = await readCases(root, 'dev');
  const left = createSheet('scratch', 'dev', 'alice', cases);
  const right = createSheet('scratch', 'dev', 'bob', cases);
  expect(left.cases[0]).toEqual({
    caseId: source.caseId,
    roleId: source.roleId,
    input: source.input,
    points: null,
  });
  expect(left.cases).toEqual(right.cases);
  expect(left.annotatorId).not.toBe(right.annotatorId);
  await writeNewFile(join(root, 'worksheet.json'), JSON.stringify(left));
  await expect(
    writeNewFile(join(root, 'worksheet.json'), JSON.stringify(right)),
  ).rejects.toMatchObject({ code: 'EEXIST' });
  expect(JSON.parse(await readFile(join(root, 'worksheet.json'), 'utf8'))).toEqual(left);
});

disk(
  'checks the whole worksheet before importing and preserves existing originals',
  async ({ root }) => {
    const data = completed();
    const changed = structuredClone(data);
    changed.cases[1]!.points[0]!.evidence[0]!.charStart = 1;
    changed.cases[1]!.points[0]!.evidence[0]!.charEnd = 2;
    await expect(importSheet(root, blank, changed)).rejects.toThrow('无法在候选人原话中定位');
    expect(await readdir(root)).toEqual([]);
    await expect(importSheet(root, blank, blank)).rejects.toThrow('尚未填写');
    const stale = structuredClone(data);
    stale.cases[1]!.input.answer += '已变更';
    await expect(importSheet(root, blank, stale)).rejects.toThrow('源材料已变化');
    for (const modified of [
      { ...data, annotatorId: 'bob' },
      { ...data, split: 'test' },
      { ...data, pool: 'formal' },
      { ...data, cases: [data.cases[0]] },
      { ...data, cases: [data.cases[0], data.cases[0]] },
    ]) {
      await expect(importSheet(root, blank, modified)).rejects.toThrow();
    }
    const original = completed();
    original.cases[1]!.points[0]!.judgeable = false;
    await writeNewFile(
      join(root, 'annotations/raw/alice', second.caseId + '.json'),
      JSON.stringify({
        caseId: second.caseId,
        annotatorId: 'alice',
        points: original.cases[1]!.points,
      }),
    );
    await expect(importSheet(root, blank, data)).rejects.toThrow('已保留原件');
    expect(await readRaw(root, 'alice', source)).toBeNull();
    expect((await readRaw(root, 'alice', second))?.points[0]?.judgeable).toBe(false);
  },
);

disk(
  'accepts explicit empty judgments and makes concurrent retries idempotent',
  async ({ root }) => {
    const data = completed();
    data.cases[1]!.points = [];
    const writes = await Promise.all([
      importSheet(root, blank, data),
      importSheet(root, blank, data),
    ]);
    expect(writes.reduce((sum, r) => sum + r.created, 0)).toBe(2);
    expect((await readRaw(root, 'alice', second))?.points).toEqual([]);
    expect(await importSheet(root, blank, data)).toEqual({ created: 0, unchanged: 2 });
    expect(await readdir(join(root, 'annotations/raw/alice'))).toHaveLength(2);
  },
);
