import { findClip } from '../db/repositories/answer-clips';
import { interviewAnswer, interviewSeq } from '../../lib/interviews';
import { plannerPrompt } from '../agents/planner/prompts';
import { roleForProject, snapshotSchema, projectCurriculum } from './project-role';
import {
  archiveMockTranscript,
  insertInterview,
  latestReportId,
  readInterview,
  updateState,
  type SavedInterview,
} from '../db/repositories/interviews';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { readPrepChecklist } from '../db/repositories/prep-checklists';
import { readInterviewSettings } from '../db/repositories/users';
import { planInterviewTopics } from '../domain/interview-plan';
import { readProject } from '../db/repositories/projects';
import {
  advanceInterview,
  createInterviewState,
  type InterviewState,
} from '../domain/interview-state';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { queueReview, reviewJob } from './reviews';

export { listInterviews } from '../db/repositories/interviews';
export const interviewJobType = 'interview.step';
const key = (id: string, version: number) => id + '/' + version;
function queueStep(ctx: ServiceContext, row: SavedInterview) {
  return enqueueJob(ctx, {
    type: interviewJobType,
    idempotencyKey: key(row.id, row.version),
    payload: { projectId: row.projectId, interviewId: row.id, version: row.version },
    maxAttempts: 2,
  });
}

/** Save the question/answer and its next unit of work in the same transaction. */
export async function persistTransition(
  ctx: ServiceContext,
  row: SavedInterview,
  state: InterviewState,
) {
  const ended = state.status === 'abandoned' || state.status === 'completed';
  const saved = await updateState(ctx, row, state, ended ? new Date() : null);
  if (!saved) return false;
  if (ended) {
    const { revisionId, hasAnswers } = await archiveMockTranscript(ctx, saved);
    if (hasAnswers)
      await queueReview(
        ctx,
        { projectId: row.projectId, interviewId: row.id, revisionId },
        state.rubricVersion,
      );
  } else if (state.status === 'asking' || state.status === 'deciding') {
    await queueStep(ctx, saved);
  }
  return true;
}

export async function startInterview(ctx: ServiceContext, projectId: string, id: string) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  const existing = await readInterview(ctx, projectId, id);
  if (existing?.source === 'mock') return;
  if (existing) throw new AppError('not_found');
  const role = await roleForProject(project, project.materialTopics);
  const resumeId = project.currentResumeId,
    jdId = project.currentJdId;
  const basis =
    resumeId && jdId
      ? {
          projectId,
          resumeId,
          jdId,
          roleConfigVersion: role.version,
          promptVersion: plannerPrompt.version,
        }
      : null;
  const [settings, list] = await Promise.all([
    readInterviewSettings(ctx),
    basis ? readPrepChecklist(ctx, projectId, { current: basis }) : null,
  ]);
  const currentItems =
    list &&
    list.resumeId === resumeId &&
    list.jdId === jdId &&
    list.roleConfigVersion === role.version &&
    list.promptVersion === plannerPrompt.version
      ? list.items
      : [];
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const initialTopics = snapshot
    ? projectCurriculum(snapshot.plan, snapshot.bank, project.id, project.materialTopics)
        .areas.map((area) => area.topics[0]!)
        .map((t) => ({ skillId: t.skillId, skillTitle: t.title, priority: 'high' as const }))
    : [];
  const topics = planInterviewTopics(
    role,
    currentItems.length ? currentItems : initialTopics,
    settings.mainQuestionCount,
    parseInt(id.slice(0, 8), 16),
  ).map((topic) => ({
    ...topic,
    skillIds: topic.skillIds.filter((s) => !s.startsWith(role.roleId + '.personal.')),
  }));
  const state = advanceInterview(createInterviewState(role, topics, settings.maxFollowUps), {
    type: 'start',
  });
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await insertInterview(tx, { id, projectId, state, resumeId, jdId });
    if (row) await queueStep(tx, row);
    else if ((await readInterview(tx, projectId, id))?.source !== 'mock')
      throw new AppError('not_found');
  });
}

export async function submitInterviewAnswer(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  seq: number,
  text: string,
  clipId?: string,
) {
  if (!interviewAnswer.safeParse(text).success || !interviewSeq.safeParse(seq).success)
    throw new AppError('validation');
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, id, true);
    if (!row) throw new AppError('not_found');
    let answerAudioId: string | undefined;
    if (clipId) {
      const clip = await findClip(tx, { projectId, interviewId: id, seq, clipId });
      if (!clip) throw new AppError('not_found');
      if (clip.status !== 'ready') throw new AppError('conflict');
      answerAudioId = clip.assetId;
    }
    const previous = row.state.turns[seq - 1];
    if (previous?.answer === text && previous.answerAudioId === answerAudioId) return;
    if (row.status !== 'awaiting_answer' || row.state.turns.at(-1)?.seq !== seq)
      throw new AppError('conflict');
    const answered = advanceInterview(row.state, {
      type: 'answer',
      text,
      answerAudioId,
      answeredAt: new Date().toISOString(),
    });
    await persistTransition(
      tx,
      row,
      row.source === 'retake' ? advanceInterview(answered, { type: 'apply_limit' }) : answered,
    );
  });
}

export async function finishInterview(ctx: ServiceContext, projectId: string, id: string) {
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, id, true);
    if (!row) throw new AppError('not_found');
    if (!row.endedAt)
      await persistTransition(tx, row, advanceInterview(row.state, { type: 'abandon' }));
  });
}

export async function retryInterview(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  version: number,
) {
  const row = await readInterview(ctx, projectId, id);
  if (!row) throw new AppError('not_found');
  if (row.version !== version || row.endedAt) return;
  const job = await findJobByKey(ctx, interviewJobType, key(id, version));
  if (job) await retryFailedJob(ctx, interviewJobType, job.id);
}

export async function interviewView(ctx: ServiceContext, projectId: string, id: string) {
  const [project, row] = await Promise.all([
    readProject(ctx, projectId),
    readInterview(ctx, projectId, id),
  ]);
  if (!project || !row) return null;
  const pending = row.status === 'asking' || row.status === 'deciding';
  const job = pending ? await findJobByKey(ctx, interviewJobType, key(id, row.version)) : null;
  const turns = row.state.turns.map(
    ({ seq, mainIndex, followUpIndex, question, answer, answerAudioId }) => ({
      seq,
      mainIndex,
      followUpIndex,
      question,
      answer,
      answerAudioId,
    }),
  );
  return {
    projectTitle: project.title,
    retake: row.state.retake,
    reviewJob:
      row.endedAt && row.state.turns.some((t) => t.answer !== null)
        ? await reviewJob(ctx, projectId, id)
        : undefined,
    reviewId: row.endedAt ? await latestReportId(ctx, projectId, id) : null,
    status: row.status,
    ended: !!row.endedAt,
    version: row.version,
    jobId: job?.id,
    jobStatus: job?.status,
    jobError: job?.lastError,
    failed: job?.status === 'failed' || job?.status === 'cancelled',
    turns,
  };
}
