import { supplementSource } from '../../lib/fact-supplement';
import { z } from 'zod';
import { roleIdSchema } from '../../lib/role-id';
import type { RoleConfig } from '../content/role-config';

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
  supplements: z.array(supplementSource).optional(),
  questionMaterial: z.string().max(650).optional(),
  originalContext: z
    .array(z.strictObject({ speakerRole: z.enum(['interviewer', 'candidate']), text: z.string() }))
    .optional(),
  followUpIndex: z.int().nonnegative().default(0),
  questionUtteranceIds: ids.nonempty(),
  answerUtteranceIds: ids,
  utterances: z.array(utterance),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;

// Both review conditions receive exactly this background and dialogue.
export function prepareReviewInput(input: ReviewInput, role: RoleConfig) {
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
  const materials = {
    roleName: role.name,
    followUpIndex: qa.followUpIndex,
    ...(qa.questionMaterial && {
      questionMaterial: {
        source: '候选人看到的题目材料。可用来理解题目或核对事实，不属于候选人的回答。',
        text: qa.questionMaterial,
      },
    }),
    ...(qa.originalContext?.length ? { originalContext: qa.originalContext } : {}),
    ...(qa.supplements?.length
      ? {
          postInterviewBackground: {
            source: '用户事后补充，仅供理解背景；回答证据须引用本轮候选人发言。',
            notes: qa.supplements,
          },
        }
      : {}),
    documents: { resume: qa.resume?.text ?? null, jobDescription: qa.jobDescription?.text ?? null },
    questionUtteranceIds: qa.questionUtteranceIds,
    answerUtteranceIds: qa.answerUtteranceIds,
    dialogue: qa.utterances.map(({ utteranceId, speakerRole, text }) => ({
      utteranceId,
      speakerRole,
      text,
    })),
  };
  const source = {
    qaItemId: qa.qaItemId,
    revisionId: qa.revisionId,
    roleId: qa.roleId,
    roleConfigVersion: qa.roleConfigVersion,
    rubricVersion: qa.rubricVersion,
    resumeId: qa.resume?.id ?? null,
    jdId: qa.jobDescription?.id ?? null,
  };
  return { qa, source, utterances, candidates, hasAnswer: candidates.length > 0, materials };
}
