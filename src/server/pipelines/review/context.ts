import { z } from 'zod';
import { roleIdSchema } from '../../../lib/role-id';
import type { ReviewerMaterials } from '../../agents/reviewer/schema';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import { searchKnowledgeCards } from '../../retrieval/search-knowledge-cards';

const id = z.string().min(1);
const ids = z.array(id).refine((values) => new Set(values).size === values.length, 'Repeated ID.');
const document = z.strictObject({ id, text: z.string() }).nullable();
const utterance = z.strictObject({
  utteranceId: id,
  revisionId: id,
  speakerRole: z.enum(['candidate', 'interviewer', 'unknown']),
  text: z.string(),
  mediaAssetId: id.nullish(),
  timingPrecision: z.enum(['segment', 'chunk', 'none']).default('none'),
  startMs: z.int().nonnegative().nullish(),
  endMs: z.int().nonnegative().nullish(),
});
export const reviewInputSchema = z.strictObject({
  revisionId: id,
  qaItemId: id,
  roleId: roleIdSchema,
  roleConfigVersion: id,
  rubricVersion: id,
  resume: document,
  jobDescription: document,
  skillIds: ids,
  followUpIndex: z.int().nonnegative().default(0),
  questionUtteranceIds: ids.nonempty(),
  answerUtteranceIds: ids,
  utterances: z.array(utterance),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;

export function prepareReview(
  input: ReviewInput,
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
) {
  const qa = reviewInputSchema.parse(input);
  if (
    qa.roleId !== role.roleId ||
    qa.roleConfigVersion !== role.version ||
    qa.rubricVersion !== role.rubricVersion
  )
    throw new Error('Review requires its pinned role configuration and rubric.');
  const skills = new Set(role.skills.flatMap((area) => area.topics.map((t) => t.skillId)));
  if (qa.skillIds.some((id) => !skills.has(id))) throw new Error('Unknown review skill.');
  const utterances = new Map(qa.utterances.map((u) => [u.utteranceId, u]));
  if (
    utterances.size !== qa.utterances.length ||
    qa.utterances.some((u) => u.revisionId !== qa.revisionId)
  )
    throw new Error('Duplicate utterance or mismatched transcript revision.');
  const questions = new Set(qa.questionUtteranceIds);
  if (
    qa.answerUtteranceIds.some((id) => questions.has(id)) ||
    [...qa.questionUtteranceIds, ...qa.answerUtteranceIds].some((id) => !utterances.has(id))
  )
    throw new Error('Invalid QA utterance boundaries.');

  const candidates = qa.answerUtteranceIds
    .map((id) => utterances.get(id)!)
    .filter((u) => u.speakerRole === 'candidate' && u.text.trim());
  const query = [
    ...qa.questionUtteranceIds.map((id) => utterances.get(id)!.text),
    ...candidates.map((u) => u.text),
  ].join('\n');
  // The archived skills describe the main topic. A follow-up may assess another skill in this role.
  const scopedSkills = qa.followUpIndex > 0 ? [] : qa.skillIds;
  const retrieval = searchKnowledgeCards(role.roleId, cards, { query, skillIds: scopedSkills });
  const materials: ReviewerMaterials = {
    roleName: role.name,
    followUpIndex: qa.followUpIndex,
    documents: { resume: qa.resume?.text ?? null, jobDescription: qa.jobDescription?.text ?? null },
    questionUtteranceIds: qa.questionUtteranceIds,
    answerUtteranceIds: qa.answerUtteranceIds,
    dialogue: qa.utterances.map(({ utteranceId, speakerRole, text }) => ({
      utteranceId,
      speakerRole,
      text,
    })),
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
  return { qa, utterances, hasAnswer: candidates.length > 0, materials, retrieval };
}

export type ReviewContext = ReturnType<typeof prepareReview>;
