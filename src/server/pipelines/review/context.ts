import type { ReviewScopeMode } from '../interview-review-scope';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import type { PublicCard } from '../../domain/public-card';
import { prepareReviewInput, type ReviewInput } from '../../domain/review-input';
import { searchKnowledgeCards } from '../../retrieval/search-knowledge-cards';
import { retrievalSnapshotSchema } from '../../retrieval/retrieval-snapshot';

export { reviewInputSchema, type ReviewInput } from '../../domain/review-input';

export function prepareReview(
  input: ReviewInput,
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
  pinnedCard?: PublicCard,
  reviewScopeMode?: ReviewScopeMode,
) {
  const shared = prepareReviewInput(input, role);
  const { qa, utterances, candidates } = shared;
  const query = [
    ...qa.questionUtteranceIds.map((id) => utterances.get(id)!.text),
    ...candidates.map((u) => u.text),
  ].join('\n');
  // The archived skills describe the main topic. A follow-up may assess another skill in this role.
  const scopedSkills = qa.followUpIndex > 0 ? [] : qa.skillIds;
  const searched = searchKnowledgeCards(role.roleId, cards, { query, skillIds: scopedSkills });
  const cardId = pinnedCard && 'card.' + role.roleId + '.bank-' + pinnedCard.id.replace('.', '-');
  const retrieval =
    pinnedCard && cardId
      ? retrievalSnapshotSchema.parse({
          ...searched,
          hits: [
            {
              cardId,
              cardVersion: String(pinnedCard.version),
              passageId: cardId + '#p1',
              title: pinnedCard.title,
              sourceTitle: pinnedCard.sourceTitle,
              sourceUrl: pinnedCard.sourceUrl,
              sourceVersion: pinnedCard.sourceVersion,
              text: pinnedCard.knowledge + '\n' + pinnedCard.pitfall,
              pinned: true,
              score: 1,
            },
            ...searched.hits.filter((hit) => hit.cardId !== cardId).slice(0, searched.limit - 1),
          ],
        })
      : searched;
  const materials = {
    ...shared.materials,
    ...(reviewScopeMode && { reviewScopeMode }),
    criteria: role.criteria
      .filter((c) => !c.deprecated && (!scopedSkills.length || scopedSkills.includes(c.skillId)))
      .map(({ criterionId, skillId, description }) => ({ criterionId, skillId, description })),
    passages: retrieval.hits.map(({ passageId, title, sourceTitle, text }) => ({
      passageId,
      title,
      sourceTitle,
      text,
    })),
  };
  return {
    qa,
    source: shared.source,
    utterances,
    hasAnswer: shared.hasAnswer,
    materials,
    retrieval,
  };
}

export type ReviewContext = ReturnType<typeof prepareReview>;
