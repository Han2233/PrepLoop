import { prepItemsSchema } from '../../lib/prep-checklist';
import { planPreparation } from '../agents/planner';
import type { PlannerMaterials } from '../agents/planner/schema';
import type { generateStructured } from '../ai';
import type { CallContext } from '../ai/call-record';
import type { KnowledgeCard } from '../content/knowledge-card';
import type { RoleConfig } from '../content/role-config';
import { searchKnowledgeCards } from '../retrieval/search-knowledge-cards';

const order = { high: 0, medium: 1, low: 2 };
export async function prepareChecklist(
  role: RoleConfig,
  documents: PlannerMaterials['documents'],
  cards: readonly KnowledgeCard[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
) {
  const skills = role.skills.flatMap((area) =>
    area.topics
      .filter((topic) => !topic.deprecated)
      .map(({ skillId, title }) => ({ skillId, title, area: area.title })),
  );
  const titles = new Map(skills.map(({ skillId, title }) => [skillId, title]));
  const result = await planPreparation(
    { roleName: role.name, skills, documents },
    ctx,
    signal,
    generate,
  );
  const items = result.output.items
    .map((item) => {
      const skillTitle = titles.get(item.skillId)!;
      const evidence = item.evidence.map(({ source, quote }) => {
        const charStart = documents[source].indexOf(quote);
        return { source, quote, charStart, charEnd: charStart + quote.length };
      });
      const hit = searchKnowledgeCards(role.roleId, cards, {
        skillIds: [item.skillId],
        query: [skillTitle, ...evidence.map(({ quote }) => quote)].join(' '),
        limit: 1,
      }).hits[0];
      const reference = hit
        ? {
            cardId: hit.cardId,
            cardVersion: hit.cardVersion,
            passageId: hit.passageId,
            title: hit.title,
            sourceTitle: hit.sourceTitle,
            sourceUrl: hit.sourceUrl,
          }
        : null;
      return { ...item, skillTitle, evidence, reference };
    })
    .sort((left, right) => order[left.priority] - order[right.priority]);
  return {
    items: prepItemsSchema.parse(items),
    invocationId: result.invocationId,
    attempt: result.attempt,
  };
}
