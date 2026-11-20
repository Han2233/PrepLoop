import { expect, it } from 'vitest';
import { loadKnowledgeCards } from '../src/server/content/load-knowledge-cards';
import { loadRoleConfig } from '../src/server/content/load-role-config';
import { retrievePassages } from '../src/server/retrieval/search-knowledge-cards';

const priorityAreas = [
  { roleId: 'backend', areas: ['database', 'cache', 'api'] },
  { roleId: 'ai_app', areas: ['rag', 'tools', 'evaluation'] },
];

it.each(priorityAreas)(
  'ships reference passages for every priority skill in $roleId',
  async ({ roleId, areas }) => {
    const role = await loadRoleConfig(roleId);
    const cards = await loadKnowledgeCards(role);
    const covered = new Set(cards.flatMap((card) => card.skills));

    for (const areaId of areas) {
      const area = role.skills.find((group) => group.areaId === areaId);
      const missing = area?.topics.map((topic) => topic.skillId).filter((id) => !covered.has(id));
      expect(missing, areaId).toEqual([]);
    }
  },
);

it.each([
  {
    roleId: 'backend',
    query: '先删缓存再写数据库，为什么旧价格会被重新放进缓存？',
    cardId: 'card.backend.cache-aside-writes',
  },
  {
    roleId: 'ai_app',
    query: '产品编号要精确匹配，同义问法又要找到，关键词和向量的两份排名怎么合并？',
    cardId: 'card.ai_app.hybrid-ranking',
  },
])(
  'resolves a $roleId practice question to its published source',
  async ({ roleId, query, cardId }) => {
    const snapshot = await retrievePassages(roleId, { query, limit: 1 });
    expect(snapshot.hits).toHaveLength(1);
    expect(snapshot.hits[0]).toMatchObject({
      cardId,
      passageId: expect.stringMatching(/#p[1-9]\d*$/),
      sourceUrl: expect.stringMatching(/^https:\/\//),
      text: expect.any(String),
    });
  },
);
