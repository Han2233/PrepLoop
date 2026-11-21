import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { roleIdSchema } from '../../lib/role-id';
import { parseKnowledgeCard, type KnowledgeCard } from './knowledge-card';
import type { RoleConfig } from './role-config';

const knowledgeCardsDirectory = join(process.cwd(), 'content', 'knowledge-cards');

async function entries(directory: string) {
  const files = await readdir(directory, { withFileTypes: true });
  return files
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export async function listCardRoleIds(root = knowledgeCardsDirectory) {
  if (!(await lstat(root)).isDirectory()) throw new Error('需要实际知识卡片目录 ' + root);
  const roles = await entries(root);
  return roles.map((entry) => {
    if (!entry.isDirectory() || !roleIdSchema.safeParse(entry.name).success) {
      throw new Error('知识卡片根目录下的无效条目 ' + entry.name);
    }
    return entry.name;
  });
}

export async function loadKnowledgeCards(
  role: Pick<RoleConfig, 'roleId' | 'skills'>,
  root = knowledgeCardsDirectory,
): Promise<KnowledgeCard[]> {
  const id = roleIdSchema.parse(role.roleId);
  if (!(await listCardRoleIds(root)).includes(id)) return [];
  // The lesson API explicitly traces the production card directory; tests can inject another root.
  const roleDirectory = join(/* turbopackIgnore: true */ root, id);
  const areas = new Set(role.skills.map((area) => area.areaId));
  const skills = new Set(role.skills.flatMap((area) => area.topics.map((topic) => topic.skillId)));
  const seen = new Map<string, string>();
  const cards: KnowledgeCard[] = [];

  for (const area of await entries(roleDirectory)) {
    const folder = id + '/' + area.name;
    if (!area.isDirectory() || !areas.has(area.name))
      throw new Error('无效的知识卡片领域目录 ' + folder);
    for (const file of await entries(join(roleDirectory, area.name))) {
      const label = folder + '/' + file.name;
      if (!file.isFile() || !file.name.endsWith('.md'))
        throw new Error('需要 Markdown 卡片文件 ' + label);
      try {
        const card = parseKnowledgeCard(
          await readFile(join(roleDirectory, area.name, file.name), 'utf8'),
        );
        if (!card.id.startsWith('card.' + id + '.'))
          throw new Error('卡片 ID 与岗位不一致 ' + card.id);
        const previous = seen.get(card.id);
        if (previous) throw new Error('重复的卡片 ID ' + card.id + '，首次出现在 ' + previous);
        for (const skill of card.skills) {
          if (!skills.has(skill)) throw new Error('找不到本岗位的技能 ' + skill);
        }
        seen.set(card.id, label);
        cards.push(card);
      } catch (error) {
        throw new Error(label + ' — ' + (error instanceof Error ? error.message : String(error)), {
          cause: error,
        });
      }
    }
  }
  return cards;
}
