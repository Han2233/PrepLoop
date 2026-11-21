import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { z } from 'zod';

/** Paths are relative and use forward slashes on all supported platforms. */
export async function listFiles(
  root: string,
  skipDirectory?: (relative: string) => boolean,
): Promise<string[]> {
  const info = await lstat(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!info) return [];
  if (!info.isDirectory()) throw new Error('需要实际目录 ' + root);
  const paths: string[] = [];
  async function visit(relative: string) {
    for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
      const path = relative ? relative + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        if (!skipDirectory?.(path)) await visit(path);
      } else if (entry.isFile()) paths.push(path);
      else throw new Error('不支持符号链接或特殊文件 ' + path);
    }
  }
  await visit('');
  return paths.sort();
}

export async function readJson<S extends z.ZodType>(
  filename: string,
  schema: S,
): Promise<z.output<S>> {
  const source = await readFile(filename, 'utf8');
  let value: unknown;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(filename + ' — JSON 格式无效');
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => issue.path.join('.') + ' ' + issue.message);
    throw new Error(filename + ' — ' + issues.join(' / '));
  }
  return result.data;
}
