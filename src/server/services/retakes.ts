import { alignAnswers, comparisonSide } from '../../lib/answer-comparison';
import { completedRetakes } from '../db/repositories/retakes';
import { questionSupplements } from './fact-supplements';
import { reviewDetail } from './review-detail';
import { roleForProject } from './project-role';
import { readProject } from '../db/repositories/projects';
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
) {
  const [project, saved] = await Promise.all([
    readProject(ctx, projectId),
    readCompletedReview(ctx, projectId, reviewId),
  ]);
  const original = saved?.items.find(({ qa }) => qa.id === qaItemId);
  if (
    !project ||
    !saved ||
    !original ||
    original.item.status !== 'reviewed' ||
    original.qa.retakeOfQaItemId
  )
    throw new AppError('not_found');
  const archive = await readReviewArchive(ctx, saved.report);
  if (!archive) throw new AppError('not_found');
  const { qa } = original;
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
    roleForProject(project),
    questionSupplements(ctx, projectId, qa.id),
  ]);
  const active = role.skills.flatMap((a) => a.topics.filter((t) => !t.deprecated));
  const skills = active.filter((t) => qa.skillIds.includes(t.skillId));
  const state: InterviewState = {
    ...createInterviewState(
      role,
      [
        {
          focus: skills.map((t) => t.title).join('、') || '原题复测',
          skillIds: skills.map((t) => t.skillId),
        },
      ],
      0,
    ),
    questionsVersion: saved.report.questionsVersion,
    status: 'awaiting_answer',
    retake: { reviewId, qaItemId, followUpIndex: qa.followUpIndex, context, supplements },
    turns: [
      {
        seq: 1,
        parentSeq: null,
        mainIndex: 0,
        followUpIndex: 0,
        call: null,
        question,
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
