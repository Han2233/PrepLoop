import {
  interviewPressureSchema,
  sessionCount,
  sessionOptionsSchema,
  sessionReserveCount,
  type InterviewPressure,
  type SessionOptions,
} from '../../lib/interview-session';
import { findClip } from '../db/repositories/answer-clips';
import { classifyRoleArchetype } from '../../lib/role-archetype';
import {
  formatAnswerWithScratchpad,
  interviewAnswer,
  interviewScratchpadSchema,
  interviewSeq,
  type InterviewScratchpad,
} from '../../lib/interviews';
import {
  archiveMockTranscript,
  insertInterview,
  latestReportId,
  readInterview,
  updateState,
  type SavedInterview,
} from '../db/repositories/interviews';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { hasAnsweredInterviewQuestion } from '../db/repositories/interview-practice';
import { readInterviewSettings } from '../db/repositories/users';
import { planInterviewTopics } from '../domain/interview-plan';
import { readProject } from '../db/repositories/projects';
import {
  advanceInterview,
  createInterviewState,
  defaultMaxFollowUpsForRound,
  remainingTime,
  type InterviewState,
} from '../domain/interview-state';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { assertRouteCurrent } from './project-refresh';
import { isInternetSnapshot, snapshotSchema, readProjectRole } from './project-role';
import { schedulePracticeGrowth } from './practice-growth';
import {
  queueReviewAdvance,
  enableReviewAdvance,
  reviewAdvanceActive,
  closeReviewAdvanceQueue,
} from './review-advance';
import { queuePreview } from './interview-preview';
import { enqueueJob } from './jobs';
import { queueReview, reviewJob } from './reviews';
import {
  chooseInterviewPracticeTopic,
  interviewPool,
  prepareInterviewPractice,
} from './interview-practice';

export { recommendInterviewPractice } from './interview-practice';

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
    if (saved.state.session) await closeReviewAdvanceQueue(ctx, saved);
    const { revisionId, hasAnswers } = await archiveMockTranscript(ctx, saved);
    if (hasAnswers)
      await queueReview(
        ctx,
        { projectId: row.projectId, interviewId: row.id, revisionId },
        state.rubricVersion,
        state,
      );
    if (hasAnswers && row.source === 'mock' && !state.materialInterview)
      await schedulePracticeGrowth(ctx, row.projectId, state);
  } else if (state.status === 'asking' || state.status === 'deciding') {
    await queueStep(ctx, saved);
    if (state.status === 'deciding') await queueReviewAdvance(ctx, saved);
  } else if (state.status === 'awaiting_answer') {
    await queuePreview(ctx, saved);
  }
  return true;
}

export async function interviewCapacity(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  if (project.intakeGoal !== null && !project.intakeSnapshot) return 0;
  return (await interviewPool(ctx, project)).eligibleCount;
}

export async function interviewAreas(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  if (project.intakeGoal !== null && !project.intakeSnapshot) return [];
  const { role } = await interviewPool(ctx, project);
  return role.skills
    .map(({ areaId, title, topics }) => ({
      areaId,
      title,
      count: new Set(topics.filter((t) => !t.deprecated).map((t) => t.skillId)).size,
    }))
    .filter((a) => a.count > 0);
}

export async function startInterview(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  options: {
    skillId?: string;
    quick?: boolean;
    session?: SessionOptions;
    pressure?: InterviewPressure;
    advanceReview?: boolean;
  } = {},
) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  const existing = await readInterview(ctx, projectId, id);
  if (existing?.source === 'mock') return;
  if (existing) throw new AppError('not_found');
  if (project.intakeSnapshot && !isInternetSnapshot(snapshotSchema.parse(project.intakeSnapshot)))
    throw new AppError('internet_role_required');
  const single = options.quick || options.skillId !== undefined;
  const session = options.session && sessionOptionsSchema.parse(options.session);
  const pressure =
    options.pressure !== undefined
      ? interviewPressureSchema.parse(options.pressure)
      : session?.pressure;
  if (session && (single || (session.areaId && session.minutes !== 15)))
    throw new AppError('validation');
  const [selection, settings] = await Promise.all([
    prepareInterviewPractice(ctx, project, session?.round === 'hr'),
    readInterviewSettings(ctx),
  ]);
  const { role, checklist, record, routeAreas } = selection;
  if (session?.areaId && !role.skills.some((area) => area.areaId === session.areaId))
    throw new AppError('not_found');
  const plannedMainCount = single
    ? 1
    : session
      ? sessionCount(session, settings)
      : settings.mainQuestionCount;
  const reserveTopics = session ? sessionReserveCount(session) : 0;
  const topics =
    options.skillId !== undefined
      ? [chooseInterviewPracticeTopic(selection, options.skillId)]
      : planInterviewTopics(role, checklist, plannedMainCount, parseInt(id.slice(0, 8), 16), {
          session,
          reserveTopics,
          memory: record,
          routeAreas,
          routeOnly: single && checklist.length > 0,
        });
  if (!topics.length) throw new AppError('conflict');
  const maxFollowUps = single
    ? 0
    : defaultMaxFollowUpsForRound(session?.round, settings.maxFollowUps);
  const state = advanceInterview(
    {
      ...createInterviewState(role, topics, maxFollowUps),
      ...(session && { session: pressure ? { ...session, pressure } : session }),
      ...(pressure && { pressure }),
      ...(topics.length > plannedMainCount && { plannedMainCount }),
      ...(single ? { guidedPractice: true as const } : {}),
    },
    {
      type: 'start',
    },
  );
  const { currentResumeId: resumeId, currentJdId: jdId } = project;
  const first = topics[0]!;
  const skillId = single ? first.skillIds[0] : undefined;
  const ready =
    skillId && first.practice?.approach === 'baseline' && !record.get(skillId)?.sessions
      ? selection.readyQuestions.get(skillId)
      : undefined;
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    await assertRouteCurrent(tx, project);
    let initialState = state;
    if (ready) {
      if (await hasAnsweredInterviewQuestion(tx, projectId, ready.question)) {
        initialState = {
          ...state,
          plan: [
            {
              ...first,
              practice: {
                ...first.practice,
                approach: 'different_judgment',
                recentQuestions: [ready.question],
              },
            },
          ],
        };
      } else {
        initialState = advanceInterview(state, {
          type: 'present_main',
          draft: {
            question: ready.question,
            basis: null,
            questionTemplateId: null,
            targetCriterionIds: [],
          },
          call: ready.call,
        });
      }
    }
    const row = await insertInterview(tx, { id, projectId, state: initialState, resumeId, jdId });
    if (row) {
      if (session && options.advanceReview) await enableReviewAdvance(tx, projectId, id);
      if (initialState.status === 'asking') await queueStep(tx, row);
    } else if ((await readInterview(tx, projectId, id))?.source !== 'mock')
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
  finish = false,
  scratchpad?: InterviewScratchpad | null,
) {
  if (!interviewSeq.safeParse(seq).success) throw new AppError('validation');
  const parsedScratchpad =
    scratchpad !== undefined && scratchpad !== null
      ? interviewScratchpadSchema.safeParse(scratchpad)
      : null;
  if (parsedScratchpad && !parsedScratchpad.success) throw new AppError('validation');
  const hasScratchpad = Boolean(parsedScratchpad?.data.content);
  if (
    !interviewAnswer.safeParse(text).success &&
    (!hasScratchpad || text.includes('\0') || text.length > 8000)
  )
    throw new AppError('validation');
  const formattedText = formatAnswerWithScratchpad(text, parsedScratchpad?.data);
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
    if (previous?.answer === formattedText && previous.answerAudioId === answerAudioId) {
      if (finish && !row.endedAt && row.state.turns.at(-1)?.seq === seq)
        await persistTransition(tx, row, advanceInterview(row.state, { type: 'abandon' }));
      return;
    }
    if (row.status !== 'awaiting_answer' || row.state.turns.at(-1)?.seq !== seq)
      throw new AppError('conflict');
    const answered = advanceInterview(row.state, {
      type: 'answer',
      text: formattedText,
      answerAudioId,
      answeredAt: new Date().toISOString(),
    });
    await persistTransition(
      tx,
      row,
      answered.maxFollowUps === 0 && answered.plan.length === 1
        ? advanceInterview(answered, { type: 'apply_limit' })
        : finish
          ? advanceInterview(answered, { type: 'abandon' })
          : answered,
    );
  });
}

export async function skipInterviewQuestion(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  seq: number,
) {
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, id, true);
    if (!row) throw new AppError('not_found');
    if (row.source !== 'mock' || row.state.guidedPractice) throw new AppError('conflict');
    if (row.state.turns[seq - 1]?.skipped) return;
    if (row.status !== 'awaiting_answer' || row.state.turns.at(-1)?.seq !== seq)
      throw new AppError('conflict');
    await persistTransition(
      tx,
      row,
      advanceInterview(row.state, { type: 'skip', skippedAt: new Date().toISOString() }),
    );
  });
}

type PracticeGuide = { focus: string; points: string[] };
async function practiceGuide(
  ctx: ServiceContext,
  projectId: string,
  state: InterviewState,
): Promise<PracticeGuide> {
  const topic = state.plan[state.mainIndex]!;
  const current = state.turns.at(-1)!;
  const role = await readProjectRole(ctx, projectId, state.roleVersion);
  const criteria = role.criteria
    .filter((c) => !c.deprecated && current.targetCriterionIds.includes(c.criterionId))
    .map((c) => c.description);
  return {
    focus: topic.focus,
    points: criteria.length
      ? criteria
      : topic.practice?.routeExercise
        ? [topic.practice.routeExercise]
        : [],
  };
}

export async function revealInterviewHint(
  ctx: ServiceContext,
  projectId: string,
  id: string,
  seq: number,
  level: 1 | 2,
) {
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, id, true);
    if (!row) throw new AppError('not_found');
    const current = row.state.turns.at(-1);
    if (
      !row.state.guidedPractice ||
      row.source !== 'mock' ||
      row.status !== 'awaiting_answer' ||
      current?.seq !== seq
    )
      throw new AppError('conflict');
    if ((current.hintLevel ?? 0) >= level) return;
    const state = {
      ...row.state,
      turns: [...row.state.turns.slice(0, -1), { ...current, hintLevel: level }],
    };
    await persistTransition(tx, row, state);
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
  if (job) await retryFailedJob(ctx, interviewJobType, job.id, !!row.state.session);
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
    ({
      seq,
      mainIndex,
      followUpIndex,
      question,
      answer,
      answerAudioId,
      skipped,
      hintLevel,
      material,
    }) => ({
      seq,
      mainIndex,
      followUpIndex,
      question,
      ...(material && { material }),
      answer,
      answerAudioId,
      skipped,
      hintLevel,
    }),
  );
  const latest = row.state.turns.at(-1);
  const hintLevel = latest?.hintLevel;
  const timed = row.state.session?.minutes !== undefined;
  const remainingTopicsCount =
    timed && row.endedAt
      ? row.state.plan.length - new Set(row.state.turns.map((turn) => turn.mainIndex)).size
      : 0;
  const snapshot = project.intakeSnapshot
    ? snapshotSchema.safeParse(project.intakeSnapshot).data
    : undefined;
  const archetype = classifyRoleArchetype({
    roleId: project.roleId,
    title: snapshot?.plan.roleName ?? project.roleLabel ?? project.title,
    goal: project.intakeGoal,
  });
  return {
    archetype,
    advanceReview:
      !!row.state.session && !row.endedAt && (await reviewAdvanceActive(ctx, projectId, id)),
    session: row.state.session,
    materialInterview: !!row.state.materialInterview,
    materialQuestionCount: row.state.materialInterview ? row.state.plan.length : undefined,
    asOfMs: timed ? Date.now() : undefined,
    remainingMs: timed ? Math.max(0, remainingTime(row.state)) : undefined,
    presentedAt: timed && row.status === 'awaiting_answer' ? latest?.presentedAt : undefined,
    ...(timed &&
      row.status === 'awaiting_answer' &&
      latest?.publishedAt &&
      !latest.acknowledgedAt && { presentationPending: true }),
    remainingTopicsCount,
    guidedPractice: row.state.guidedPractice,
    assistedPractice: turns.some((turn) => turn.answer !== null && turn.hintLevel),
    practiceGuide:
      hintLevel && !row.endedAt ? await practiceGuide(ctx, projectId, row.state) : undefined,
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
