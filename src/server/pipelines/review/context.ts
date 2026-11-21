import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import { prepareReviewInput, type ReviewInput } from '../../domain/review-input';
import { searchKnowledgeCards } from '../../retrieval/search-knowledge-cards';

export { reviewInputSchema, type ReviewInput } from '../../domain/review-input';

export function prepareReview(
  input: ReviewInput,
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
) {
  const shared = prepareReviewInput(input, role);
  const { qa, utterances, candidates } = shared;
  const query = [
    ...qa.questionUtteranceIds.map((id) => utterances.get(id)!.text),
    ...candidates.map((u) => u.text),
  ].join('\n');
  // The archived skills describe the main topic. A follow-up may assess another skill in this role.
  const scopedSkills = qa.followUpIndex > 0 ? [] : qa.skillIds;
  const retrieval = searchKnowledgeCards(role.roleId, cards, { query, skillIds: scopedSkills });
  const materials = {
    ...shared.materials,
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
