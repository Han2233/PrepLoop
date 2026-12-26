import type { RoleConfig } from '../content/role-config';
import type { KnowledgeCard } from '../content/knowledge-card';
import type { readReviewArchive } from '../db/repositories/reviews';
import { reviewQuestionScope } from '../pipelines/interview-review-scope';
import { materialForTurn } from '../domain/interview-material';
import type { ReviewInput } from '../pipelines/review';
import { z } from 'zod';

type Stored = NonNullable<Awaited<ReturnType<typeof readReviewArchive>>>;
type Item = Pick<
  Stored['items'][number],
  | 'id'
  | 'seq'
  | 'parentQaItemId'
  | 'skillIds'
  | 'followUpIndex'
  | 'questionUtteranceIds'
  | 'answerUtteranceIds'
>;
type Archive = Pick<Stored, 'interview' | 'kind' | 'mediaAssetId'> & {
  items: Item[];
  speech: Pick<
    Stored['speech'][number],
    'id' | 'revisionId' | 'speakerRole' | 'text' | 'timingPrecision' | 'startMs' | 'endMs'
  >[];
};

export function reviewUsesInterviewContext(archive: Archive, item: Item) {
  if (archive.kind !== 'mock' && archive.kind !== 'retake') return false;
  const { turns, plan } = archive.interview.state;
  const turn = turns.find((t) => t.seq === item.seq);
  return turn !== undefined && !!plan[turn.mainIndex]?.contextSkillId && item.skillIds.length === 0;
}

function relatedSpeech(archive: Archive, item: Item): ReviewInput['utterances'] {
  const mainId = item.parentQaItemId ?? item.id;
  const ids = new Set(
    archive.items
      .filter((q) => q.seq <= item.seq && (q.id === mainId || q.parentQaItemId === mainId))
      .flatMap((q) => [...q.questionUtteranceIds, ...q.answerUtteranceIds]),
  );
  return archive.speech
    .filter((u) => ids.has(u.id))
    .map((u) => ({
      utteranceId: u.id,
      revisionId: u.revisionId,
      speakerRole: z.enum(['candidate', 'interviewer', 'unknown']).parse(u.speakerRole),
      text: u.text,
      mediaAssetId: archive.mediaAssetId,
      timingPrecision: z.enum(['none', 'chunk', 'segment']).parse(u.timingPrecision),
      startMs: u.startMs,
      endMs: u.endMs,
    }));
}

export function prepareReviewItem(
  archive: Archive,
  item: Item,
  revisionId: string,
  role: RoleConfig,
  cards: KnowledgeCard[],
  resume?: { id: string; text: string } | null,
  jd?: { id: string; text: string } | null,
) {
  const { roleId, roleVersion: roleConfigVersion, rubricVersion } = archive.interview.state;
  const responseSkill = role.roleId + '.interview.response';
  const interviewTurn =
    archive.kind === 'mock' || archive.kind === 'retake'
      ? archive.interview.state.turns.find((t) => t.seq === item.seq)
      : undefined;
  const { ids: scope, mode: reviewScopeMode } = reviewQuestionScope(
    role,
    archive.interview.state,
    interviewTurn,
  );
  const contextual = reviewUsesInterviewContext(archive, item) || reviewScopeMode === 'open';
  const plan = interviewTurn && archive.interview.state.plan[interviewTurn.mainIndex];
  const pinnedCard =
    !contextual && plan && item.skillIds.some((skillId) => plan.skillIds.includes(skillId))
      ? plan.practice?.publicCard
      : undefined;
  const responseRole = contextual
    ? {
        ...role,
        skills: [
          {
            areaId: 'interview',
            title: '面试沟通',
            topics: [{ skillId: responseSkill, title: '面试回答' }],
          },
        ],
        criteria:
          reviewScopeMode === 'open'
            ? [
                {
                  skillId: responseSkill,
                  criterionId: responseSkill + '.expression',
                  description:
                    '开放交流，仅依照回答原话说明表达是否清楚，不评价岗位能力，不追加问题或要求。',
                },
              ]
            : [
                {
                  skillId: responseSkill,
                  criterionId: responseSkill + '.relevance',
                  description: '回答紧扣本题，说明自己的动机、选择或行动。',
                },
                {
                  skillId: responseSkill,
                  criterionId: responseSkill + '.specificity',
                  description: '用本轮原话说明具体理由或个人贡献，区分自己的行动与团队结果。',
                },
              ],
      }
    : scope
      ? { ...role, criteria: role.criteria.filter((c) => scope.includes(c.criterionId)) }
      : role;
  const input: ReviewInput = {
    revisionId,
    qaItemId: item.id,
    roleId,
    roleConfigVersion,
    rubricVersion,
    resume: !contextual && resume ? { id: resume.id, text: resume.text } : null,
    jobDescription: !contextual && jd ? { id: jd.id, text: jd.text } : null,
    skillIds: contextual ? [responseSkill] : item.skillIds,
    followUpIndex: archive.interview.state.retake?.followUpIndex ?? item.followUpIndex,
    supplements: contextual ? undefined : archive.interview.state.retake?.supplements,
    originalContext: archive.interview.state.retake?.context,
    questionMaterial: interviewTurn && materialForTurn(archive.interview.state, interviewTurn),
    questionUtteranceIds: item.questionUtteranceIds,
    answerUtteranceIds: item.answerUtteranceIds,
    utterances: relatedSpeech(archive, item),
  };
  // Imported private question IDs do not exist as tags in the public reference library.
  const references = archive.interview.state.materialInterview
    ? cards.map((card) => ({ ...card, skills: [...card.skills, ...item.skillIds] }))
    : cards;

  return {
    input,
    responseRole,
    references: contextual ? [] : references,
    contextual,
    reviewScopeMode,
    pinnedCard,
  };
}
export type PreparedReviewItem = ReturnType<typeof prepareReviewItem>;

export function textArchive(interview: Archive['interview'], seq: number): Archive | null {
  const turn = interview.state.turns.find((t) => t.seq === seq);
  if (!turn?.answer || turn.hintLevel || turn.skipped || !turn.answeredAt) return null;
  const main = turn.parentSeq ?? turn.seq;
  const archive: Archive = { interview, kind: 'mock', mediaAssetId: null, items: [], speech: [] };
  for (const t of interview.state.turns) {
    if (t.seq > seq || (t.seq !== main && t.parentSeq !== main)) continue;
    if (t.answerAudioId || t.mainIndex !== turn.mainIndex) return null;
    const line = (speakerRole: 'interviewer' | 'candidate', text: string) => {
      const id = 'u' + archive.speech.length;
      archive.speech.push({
        id,
        revisionId: 'pending',
        speakerRole,
        text,
        timingPrecision: 'none',
        startMs: null,
        endMs: null,
      });
      return id;
    };
    archive.items.push({
      id: 'q' + t.seq,
      seq: t.seq,
      parentQaItemId: t.parentSeq === null ? null : 'q' + t.parentSeq,
      skillIds: interview.state.plan[t.mainIndex]!.skillIds,
      followUpIndex: t.followUpIndex,
      questionUtteranceIds: [line('interviewer', t.question)],
      answerUtteranceIds: t.answer === null ? [] : [line('candidate', t.answer)],
    });
  }
  return archive;
}
