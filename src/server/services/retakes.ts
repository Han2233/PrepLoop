import { retakeQuestionScope } from '../pipelines/interview-review-scope';
import { materialForTurn } from '../domain/interview-material';
import { alignAnswers, comparisonSide } from '../../lib/answer-comparison';
import { completedRetakes } from '../db/repositories/retakes';
import { questionSupplements } from './fact-supplements';
import { reviewDetail } from './review-detail';
import { readProjectRole } from './project-role';
import { insertInterview, readInterview } from '../db/repositories/interviews';
import { readCompletedReview, readReviewArchive } from '../db/repositories/reviews';
import { createInterviewState, type InterviewState } from '../domain/interview-state';
import { AppError } from '../errors';
import type { ServiceContext } from './context';

export async function startRetake(
  ctx: ServiceContext,
  projectId: string,
  reviewId: string,
  qaItemId: string,
  attemptId: string,
  options: { devilMode?: boolean } = {},
) {
  const saved = await readCompletedReview(ctx, projectId, reviewId);
  const original = saved?.items.find(({ qa }) => qa.id === qaItemId);
  if (!saved || !original || original.item.status !== 'reviewed' || original.qa.retakeOfQaItemId)
    throw new AppError('not_found');
  const archive = await readReviewArchive(ctx, saved.report);
  if (!archive) throw new AppError('not_found');
  const { qa } = original;
  const originatingTurn = archive.interview.state.turns.find((turn) => turn.seq === qa.seq);
  const planned = originatingTurn && archive.interview.state.plan[originatingTurn.mainIndex];
  const contextSkillId = qa.skillIds.length === 0 ? planned?.contextSkillId : undefined;
  const question = archive.speech
    .filter((u) => qa.questionUtteranceIds.includes(u.id))
    .map((u) => u.text)
    .join('\n');
  if (!question.trim()) throw new AppError('not_found');
  const previousIds = new Set(
    archive.items
      .filter(
        (q) =>
          qa.parentQaItemId &&
          q.seq < qa.seq &&
          (q.id === qa.parentQaItemId || q.parentQaItemId === qa.parentQaItemId),
      )
      .flatMap((q) => [...q.questionUtteranceIds, ...q.answerUtteranceIds]),
  );
  const context = archive.speech.flatMap((u) => {
    const speakerRole = u.speakerRole;
    return previousIds.has(u.id) && (speakerRole === 'candidate' || speakerRole === 'interviewer')
      ? [{ speakerRole, text: u.text } as const]
      : [];
  });
  const [role, supplements] = await Promise.all([
    readProjectRole(
      ctx,
      projectId,
      saved.report.roleConfigVersion,
      !!archive.interview.state.materialInterview,
    ),
    questionSupplements(ctx, projectId, qa.id),
  ]);
  if (
    role.roleId !== saved.report.roleId ||
    role.version !== saved.report.roleConfigVersion ||
    role.rubricVersion !== saved.report.rubricVersion
  )
    throw new AppError('role_unavailable');
  const active = role.skills.flatMap((a) => a.topics.filter((t) => !t.deprecated));
  const skills = active.filter((t) => qa.skillIds.includes(t.skillId));
  const devilMode = options.devilMode === true;
  const state: InterviewState = {
    ...createInterviewState(
      role,
      [
        {
          focus: skills.map((t) => t.title).join('、') || '原题复测',
          skillIds: skills.map((t) => t.skillId),
          ...(contextSkillId && { contextSkillId }),
          ...(planned?.practice?.publicCard &&
            skills.some(({ skillId }) => planned.skillIds.includes(skillId)) && {
              practice: {
                approach: 'baseline' as const,
                recentQuestions: [],
                publicCard: planned.practice.publicCard,
                ...(planned.practice.format && { format: planned.practice.format }),
              },
            }),
        },
      ],
      devilMode ? 2 : 0,
    ),
    ...(devilMode && { pressure: 'grilling' as const }),
    questionsVersion: saved.report.questionsVersion,
    ...(archive.interview.state.materialInterview && {
      materialInterview: archive.interview.state.materialInterview,
    }),
    status: 'awaiting_answer',
    retake: {
      reviewId,
      qaItemId,
      followUpIndex: qa.followUpIndex,
      ...(devilMode && { devilMode: true as const }),
      context,
      supplements,
    },
    turns: [
      {
        seq: 1,
        parentSeq: null,
        mainIndex: 0,
        followUpIndex: 0,
        call: null,
        question,
        material: materialForTurn(archive.interview.state, originatingTurn),
        ...retakeQuestionScope(
          role,
          archive.interview.state,
          originatingTurn,
          saved.findings.flatMap((row) =>
            row.qaItemId === qa.id &&
            row.stage === 'verified' &&
            (row.verdict === 'keep' || row.verdict === 'revise') &&
            row.finding?.criterionId
              ? [row.finding.criterionId]
              : [],
          ),
        ),
        basis: null,
        questionTemplateId: qa.questionTemplateId,
        targetCriterionIds: [],
        answer: null,
        decision: null,
      },
    ],
  };
  const row = await insertInterview(
    ctx,
    { id: attemptId, projectId, state, resumeId: saved.report.resumeId, jdId: saved.report.jdId },
    'retake',
  );
  if (!row) {
    const existing = await readInterview(ctx, projectId, attemptId);
    if (
      existing?.state.retake?.reviewId !== reviewId ||
      existing.state.retake.qaItemId !== qaItemId
    )
      throw new AppError('not_found');
  }
}

export async function answerComparison(
  ctx: ServiceContext,
  projectId: string,
  qaItemId: string,
  reviewId?: string,
) {
  const [pair] = await completedRetakes(ctx, projectId, { qaItemId, reviewId });
  if (!pair?.originalReviewId || !pair.originalQaId) return null;
  const [before, after] = await Promise.all([
    reviewDetail(ctx, projectId, pair.originalReviewId),
    reviewDetail(ctx, projectId, pair.reviewId),
  ]);
  const first = before?.questions.find((q) => q.id === pair.originalQaId);
  const second = after?.questions.find((q) => q.id === qaItemId);
  if (!before || !after || !first || !second) return null;
  return {
    projectTitle: before.projectTitle,
    ...alignAnswers(
      comparisonSide(pair.originalReviewId, before, first),
      comparisonSide(pair.reviewId, after, second),
    ),
  };
}

export function reportComparisons(ctx: ServiceContext, projectId: string, reportId: string) {
  return completedRetakes(ctx, projectId, { reportId });
}

/** List completed same-question comparisons in one query, newest first. */
export function projectComparisons(ctx: ServiceContext, projectId: string) {
  return completedRetakes(ctx, projectId);
}
