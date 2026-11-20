import { randomUUID } from 'node:crypto';
import { link, mkdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { checkAnnotationEvidence, readCaseFile } from '../dataset';
import { listFiles, readJson } from '../files';
import {
  annotationSchema,
  distinct,
  evalCaseSchema,
  idSchema,
  splitSchema,
  type Annotation,
  type EvalCase,
  type Split,
} from '../schemas/case';

export const poolSchema = z.enum(['scratch', 'formal']);
export type Pool = z.infer<typeof poolSchema>;
const sheetCase = evalCaseSchema.pick({ caseId: true, roleId: true, input: true }).extend({
  points: annotationSchema.shape.points.nullable(),
});
export const sheetSchema = z.strictObject({
  version: z.literal(1),
  pool: poolSchema,
  split: splitSchema,
  annotatorId: idSchema,
  cases: z
    .array(sheetCase)
    .min(1)
    .refine((rows) => distinct(rows.map((row) => row.caseId)), '案例 ID 重复'),
});
export type Sheet = z.infer<typeof sheetSchema>;

export async function readCases(root: string, split: Split, caseId?: string) {
  const dir = join(root, 'cases', splitSchema.parse(split));
  const names =
    caseId !== undefined
      ? [idSchema.parse(caseId) + '.json']
      : (await listFiles(dir)).filter((name) => name.endsWith('.json'));
  if (!names.length) throw new Error('所选集合没有案例 ' + split);
  return Promise.all(
    names.map((name) => {
      const id = idSchema.parse(name.slice(0, -5));
      return readCaseFile(join(dir, name), id);
    }),
  );
}

export function createSheet(
  pool: Pool,
  split: Split,
  annotatorId: string,
  cases: EvalCase[],
): Sheet {
  return sheetSchema.parse({
    version: 1,
    pool,
    split,
    annotatorId,
    cases: cases.map(({ caseId, roleId, input }) => ({ caseId, roleId, input, points: null })),
  });
}

export function jsonFile(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

/** Publish a complete file without replacing another writer's work. */
export async function writeNewFile(path: string, body: string) {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const temporary = join(dir, '.annotation-' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, body, { flag: 'wx', mode: 0o600 });
    await link(temporary, path);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function resolveOutput(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(await resolveOutput(parent), basename(path));
  }
}

export async function writeArtifact(project: string, path: string, body: string) {
  const destination = await resolveOutput(resolve(project, path));
  const withinProject = relative(await realpath(project), destination)
    .split(sep)
    .join('/');
  if (
    /^(src|content|public|scripts|drizzle|prompts|\.next|eval\/(data|frozen|runs\/formal))(\/|$)/i.test(
      withinProject,
    )
  )
    throw new Error(
      '模板与报告请保存在工作目录（例如 .data/annotations），该位置用于产品或评测原始记录',
    );
  await writeNewFile(destination, body);
}

function rawPath(root: string, annotatorId: string, caseId: string) {
  return join(
    root,
    'annotations',
    'raw',
    idSchema.parse(annotatorId),
    idSchema.parse(caseId) + '.json',
  );
}

export async function readRaw(
  root: string,
  annotatorId: string,
  example: Pick<EvalCase, 'caseId' | 'input'>,
) {
  const path = rawPath(root, annotatorId, example.caseId);
  try {
    const raw = await readJson(path, annotationSchema);
    if (raw.annotatorId !== annotatorId || raw.caseId !== example.caseId)
      throw new Error(path + ' — 原始标注的身份与路径不一致');
    checkAnnotationEvidence(path, raw, example);
    return raw;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function importSheet(root: string, blank: Sheet, value: unknown) {
  const filled = sheetSchema.parse(value);
  if (
    filled.annotatorId !== blank.annotatorId ||
    filled.pool !== blank.pool ||
    filled.split !== blank.split
  )
    throw new Error('标注者、数据目录或集合与导入目标不一致');
  const byId = new Map(filled.cases.map((row) => [row.caseId, row]));
  if (byId.size !== blank.cases.length) throw new Error('导入的案例清单与所选范围不一致');

  // Validate the entire batch, including conflicts, before publishing its first record.
  const pending: { path: string; raw: Annotation; example: Pick<EvalCase, 'caseId' | 'input'> }[] =
    [];
  for (const original of blank.cases) {
    const row = byId.get(original.caseId);
    if (!row || row.roleId !== original.roleId || !isDeepStrictEqual(row.input, original.input))
      throw new Error(original.caseId + ' — 案例缺失或源材料已变化，请重新导出核对');
    if (row.points === null) throw new Error(row.caseId + ' — 尚未填写；确认无要点时请填写空数组');
    const example = { caseId: row.caseId, input: original.input };
    const raw = { caseId: row.caseId, annotatorId: blank.annotatorId, points: row.points };
    const path = rawPath(root, blank.annotatorId, row.caseId);
    checkAnnotationEvidence(path, raw, example);
    const previous = await readRaw(root, blank.annotatorId, example);
    if (!previous) pending.push({ path, raw, example });
    else if (!isDeepStrictEqual(raw, previous))
      throw new Error(path + ' — 已有不同的原始标注，已保留原件');
  }

  let created = 0;
  for (const { path, raw, example } of pending) {
    try {
      await writeNewFile(path, jsonFile(raw));
      created++;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (!isDeepStrictEqual(await readRaw(root, blank.annotatorId, example), raw))
        throw new Error(path + ' — 已有不同的原始标注，已保留原件');
    }
  }
  return { created, unchanged: filled.cases.length - created };
}
