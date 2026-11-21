import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { reviewPromptRefs } from '../../src/server/agents/reviewer';
import { directBaselinePromptRef } from '../../src/server/agents/reviewer/direct-baseline';
import { generationParams } from '../../src/server/ai/config';
import { loadKnowledgeCards } from '../../src/server/content/load-knowledge-cards';
import { listRoleIds, createRoleConfigLoader } from '../../src/server/content/load-role-config';
import { getEnv } from '../../src/server/env';
import { retrievalDefaults } from '../../src/server/retrieval/retrieval-snapshot';
import { readJson } from '../files';
import { frozenConfigSchema, type FrozenConfig } from '../schemas/experiment';

export function digest(value: unknown) {
  const json = JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
  return createHash('sha256').update(json).digest('hex');
}
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

export async function loadSettings(root: string) {
  const rolesRoot = join(root, 'content', 'roles');
  const loadRole = createRoleConfigLoader(rolesRoot);
  const catalog = new Map(
    await Promise.all(
      (await listRoleIds(rolesRoot)).map(async (id) => {
        const role = await loadRole(id);
        const cards = await loadKnowledgeCards(role, join(root, 'content', 'knowledge-cards'));
        return [id, { role, cards }] as const;
      }),
    ),
  );
  const purposes = ['review.direct_baseline', 'review.generate', 'review.verify'] as const;
  const settings = {
    gitCommit: git(root, 'rev-parse', 'HEAD'),
    modelAlias: getEnv().DEEPSEEK_MODEL,
    generationParams: Object.fromEntries(
      purposes.map((p) => [p, generationParams(p, 'json_object')]),
    ),
    promptRefs: [directBaselinePromptRef, ...Object.values(reviewPromptRefs)].sort(),
    roleVersions: Object.fromEntries(
      [...catalog].map(([id, { role }]) => [
        id,
        { roleConfigVersion: role.version, rubricVersion: role.rubricVersion },
      ]),
    ),
    knowledgeCardsHash: digest(
      [...catalog.values()]
        .flatMap(({ cards }) => cards)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    ),
    retrievalParams: retrievalDefaults,
  };
  return { settings, catalog };
}
export type Runtime = Awaited<ReturnType<typeof loadSettings>>;

export function checkFrozen(config: FrozenConfig, settings: Runtime['settings']) {
  for (const key of Object.keys(settings) as (keyof typeof settings)[]) {
    const expected = key === 'promptRefs' ? [...config.promptRefs].sort() : config[key];
    if (!isDeepStrictEqual(expected, settings[key])) throw new Error('冻结配置不匹配：' + key);
  }
}

// The freeze record cannot contain the hash of the commit adding itself. Only freeze records
// and run artifacts may differ from the pinned code checkout.
export async function verifyFreeze(root: string, experimentId: string, runtime: Runtime) {
  const file = 'eval/frozen/' + experimentId + '.json';
  const config = await readJson(join(root, file), frozenConfigSchema);
  if (config.experimentId !== experimentId) throw new Error('冻结清单的实验 ID 不匹配');
  const tagged = frozenConfigSchema.parse(
    JSON.parse(git(root, 'show', 'refs/tags/freeze/' + experimentId + ':' + file)),
  );
  if (digest(tagged) !== digest(config)) throw new Error('冻结清单与 Git 标签不匹配');
  const paths = ['.', ':(exclude)eval/frozen', ':(exclude)eval/runs'];
  if (
    git(root, 'diff', '--name-only', config.gitCommit, '--', ...paths) ||
    git(root, 'ls-files', '--others', '--exclude-standard', '--', ...paths)
  )
    throw new Error('工作区代码或案例与冻结提交不匹配');
  const settings = { ...runtime.settings, gitCommit: config.gitCommit };

  return { config, settings };
}
