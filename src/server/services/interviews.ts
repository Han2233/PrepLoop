import { interviewAnswer, interviewSeq } from '../../lib/interviews';
import { plannerPrompt } from '../agents/planner/prompts';
import { loadRoleConfig } from '../content/load-role-config';
import {
  archiveMockTranscript,
  insertInterview,
  readInterview,
  updateState,
  type SavedInterview,
} from '../db/repositories/interviews';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { readPrepChecklist } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import {
  advanceInterview,
  createInterviewState,
  type InterviewState,
} from '../domain/interview-state';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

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
      await enqueueJob(ctx, {
        type: 'review.generate',
        idempotencyKey: revisionId,
        payload: { projectId: row.projectId, interviewId: row.id, revisionId },
      });
  } else if (state.status === 'asking' || state.status === 'deciding') {
    await queueStep(ctx, saved);
  }
  return true;
}

export async function startInterview(ctx: ServiceContext, projectId: string, id: string) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  if (await readInterview(ctx, projectId, id)) return;
  const role = await loadRoleConfig(project.roleId);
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
  const list = basis ? await readPrepChecklist(ctx, projectId, { current: basis }) : null;
  const priorities = { high: 0, medium: 1, low: 2 };
  const selected =
    list &&
    list.resumeId === resumeId &&
    list.jdId === jdId &&
    list.roleConfigVersion === role.version &&
    list.promptVersion === plannerPrompt.version
      ? [...list.items]
          .sort((a, b) => priorities[a.priority] - priorities[b.priority])
          .slice(0, 2)
          .map((item) => ({ focus: item.skillTitle, skillIds: [item.skillId] }))
      : [];
  // Rotate the role areas between sessions and reserve room for a general role question.
  const offset = parseInt(id.slice(0, 8), 16);
  for (let i = 0; i < role.skills.length && selected.length < 3; i++) {
    const area = role.skills[(offset + i) % role.skills.length]!;
    const skills = area.topics.filter(
      (t) => !t.deprecated && !selected.some((s) => s.skillIds.includes(t.skillId)),
    );
    if (skills.length) {
      const skill = skills[offset % skills.length]!;
      selected.push({ focus: skill.title, skillIds: [skill.skillId] });
    }
  }
  if (!selected.length) selected.push({ focus: role.name + '的通用岗位职责', skillIds: [] });
  const state = advanceInterview(createInterviewState(role, selected), { type: 'start' });
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await insertInterview(tx, { id, projectId, state, resumeId, jdId });
    if (row) await queueStep(tx, row);
    else if (!(await readInterview(tx, projectId, id))) throw new AppError('not_found');
  });
}

export async function submitInterviewAnswer(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  seq: number,
  text: string,
) {
  if (!interviewAnswer.safeParse(text).success || !interviewSeq.safeParse(seq).success)
    throw new AppError('validation');
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, id, true);
    if (!row) throw new AppError('not_found');
    if (row.state.turns[seq - 1]?.answer === text) return;
    if (row.status !== 'awaiting_answer' || row.state.turns.at(-1)?.seq !== seq)
      throw new AppError('conflict');
    await persistTransition(
      tx,
      row,
      advanceInterview(row.state, { type: 'answer', text, answeredAt: new Date().toISOString() }),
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
  const turns = row.state.turns.map(({ seq, mainIndex, followUpIndex, question, answer }) => ({
    seq,
    mainIndex,
    followUpIndex,
    question,
    answer,
  }));
  return {
    projectTitle: project.title,
    status: row.status,
    ended: !!row.endedAt,
    version: row.version,
    jobStatus: job?.status,
    failed: job?.status === 'failed' || job?.status === 'cancelled',
    turns,
    mainIndex: row.state.mainIndex,
    topicCount: row.state.plan.length,
  };
}
