import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JSON_SCHEMA, load, YAMLException } from 'js-yaml';
import { roleIdSchema, type RoleId } from '../../lib/role-id';
import { roleConfigSchema, type RoleConfig } from './role-config';

const rolesDirectory = join(process.cwd(), 'content', 'roles');
const requiredRoles = ['backend', 'ai_app'];
const documents = ['role.yaml', 'questions.yaml', 'rubric.yaml'];
const yamlExtension = /\.ya?ml$/i;

/** Discover additional roles by directory, while requiring both launch roles for a complete catalog. */
export async function listRoleIds(root = rolesDirectory): Promise<RoleId[]> {
  const ids: RoleId[] = [];
  // Tests inject a directory. The product role files are included explicitly in the Next.js trace.
  for (const entry of await readdir(/* turbopackIgnore: true */ root, { withFileTypes: true })) {
    if (entry.isFile() && !yamlExtension.test(entry.name)) continue;
    const id = roleIdSchema.safeParse(entry.name);
    if (!entry.isDirectory() || !id.success) throw new Error('岗位目录下的无效条目 ' + entry.name);
    ids.push(id.data);
  }
  for (const id of requiredRoles) {
    if (!ids.includes(id)) throw new Error('缺少岗位目录 ' + id);
  }
  return ids.sort();
}

async function readDocument(root: string, id: RoleId, file: string): Promise<unknown> {
  const source = await readFile(join(root, id, file), 'utf8');
  try {
    return load(source, { schema: JSON_SCHEMA });
  } catch (error) {
    if (!(error instanceof YAMLException)) throw error;
    const location = error.mark
      ? '（第 ' + (error.mark.line + 1) + ' 行，第 ' + (error.mark.column + 1) + ' 列）'
      : '';
    throw new Error(id + '/' + file + location + ' — ' + error.reason);
  }
}

async function readRoleConfig(root: string, id: RoleId): Promise<RoleConfig> {
  const directory = join(root, id);
  if (!(await lstat(directory)).isDirectory()) throw new Error('需要实际岗位目录 ' + id);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || (yamlExtension.test(entry.name) && !documents.includes(entry.name))) {
      throw new Error('岗位配置中未识别的条目 ' + id + '/' + entry.name);
    }
  }
  const [role, questions, rubric] = await Promise.all(
    documents.map((file) => readDocument(root, id, file)),
  );
  const result = roleConfigSchema.safeParse({ role, questions, rubric });
  if (!result.success) {
    const messages = result.error.issues.map(({ path, message }) => {
      const [doc, ...fields] = path;
      const field = fields
        .map((key) => (typeof key === 'number' ? '[' + key + ']' : '.' + String(key)))
        .join('');
      return id + '/' + String(doc) + '.yaml' + field + ' — ' + message;
    });
    throw new Error(messages.join('\n'));
  }
  if (result.data.roleId !== id)
    throw new Error(id + '/role.yaml.roleId — 岗位 ID 与目录名不一致 ' + result.data.roleId);
  return result.data;
}

export function createRoleConfigLoader(root: string) {
  const cache = new Map<RoleId, Promise<RoleConfig>>();
  return async (roleId: RoleId): Promise<RoleConfig> => {
    const id = roleIdSchema.parse(roleId);
    let pending = cache.get(id);
    if (!pending) {
      pending = readRoleConfig(root, id).catch((error: unknown) => {
        cache.delete(id);
        throw error;
      });
      cache.set(id, pending);
    }
    // Callers may prepare session-specific context without mutating the shared catalog.
    return structuredClone(await pending);
  };
}

export const loadRoleConfig = createRoleConfigLoader(rolesDirectory);
