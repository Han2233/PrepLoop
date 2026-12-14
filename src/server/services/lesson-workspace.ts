import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { lessonResponse, type LessonStepTarget } from '../../lib/lesson';
import { typicalDuration, type LessonGenerationSnapshot } from '../../lib/lesson-generation';
import { readProject } from '../db/repositories/projects';
import { jobs, lessonStepAnswers } from '../db/schema';
import { AppError } from '../errors';
import { personalSkillUnavailable } from './project-role';
import { classroomRecords, saveCourseAttempt } from './classroom';
import type { ServiceContext } from './context';
import { lessonJobPayload, lessonJobType, readLesson } from './lessons';

export async function lessonWorkspace(ctx: ServiceContext, projectId: string, lessonId: string) {
  const course = await readLesson(ctx, projectId, lessonId);
  if (course) {
    const [records, rows, unavailable] = await Promise.all([
      classroomRecords(ctx, course),
      ctx.db
        .select({ stepId: lessonStepAnswers.stepId, response: lessonStepAnswers.response })
        .from(lessonStepAnswers)
        .where(
          and(eq(lessonStepAnswers.ownerId, ctx.ownerId), eq(lessonStepAnswers.lessonId, lessonId)),
        ),
      personalSkillUnavailable(ctx, projectId, course.skillId),
    ]);
    return {
      ...records,
      ...(unavailable && { practiceUnavailable: true }),
      kind: 'ready' as const,
      course,
      answers: Object.fromEntries(rows.map((row) => [row.stepId, row.response])),
    };
  }
  if (!(await readProject(ctx, projectId))) return null;
  const [job] = await ctx.db
    .select({
      status: jobs.status,
      step: jobs.step,
      state: jobs.state,
      payload: jobs.payload,
      error: jobs.lastError,
      runAfter: jobs.runAfter,
    })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, lessonId), eq(jobs.type, lessonJobType)));
  const input = lessonJobPayload.safeParse(job?.payload);
  if (!job || !input.success || input.data.projectId !== projectId) return null;
  const state = job.state;
  const generation: LessonGenerationSnapshot = {
    status: job.status,
    step: job.step,
    hasPlan: Boolean(state.plan) || job.step !== 'generating',
    usesPublicSources: input.data.version === 5,
    hasSourceSelection: Boolean(state.sourceSelection),
    revisions: Array.isArray(state.revisions) ? state.revisions.length : 0,
    checkedPractice: Boolean(state.transfer || state.solution),
  };
  return {
    kind: 'job' as const,
    status: job.status,
    error: job.error,
    source: input.data.source,
    generation,
    // The current attempt starts when the job became due; a retry moves this forward.
    attemptStartedAt: job.runAfter.toISOString(),
    attemptElapsedMs: Date.now() - job.runAfter.getTime(),
    typical: await typicalLessonDuration(ctx),
  };
}

async function typicalLessonDuration(ctx: ServiceContext) {
  const rows = await ctx.db
    .select({ runAfter: jobs.runAfter, updatedAt: jobs.updatedAt })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, lessonJobType),
        eq(jobs.status, 'succeeded'),
      ),
    )
    .orderBy(desc(jobs.updatedAt))
    .limit(9);
  return typicalDuration(rows.map((row) => row.updatedAt.getTime() - row.runAfter.getTime()));
}

export async function saveStepAnswer(
  ctx: ServiceContext,
  target: LessonStepTarget,
  response: string,
  attemptId: string = randomUUID(),
  previousAttemptId?: string,
) {
  const { projectId, lessonId, stepId } = target;
  const row = await readLesson(ctx, projectId, lessonId);
  const itemIndex = row?.content.steps.findIndex((step) => step.id === stepId && step.check);
  if (!row || itemIndex === undefined || itemIndex < 0) throw new AppError('not_found');
  const answer = lessonResponse.safeParse(response);
  if (
    !answer.success ||
    !z.uuid().safeParse(attemptId).success ||
    (previousAttemptId !== undefined && !z.uuid().safeParse(previousAttemptId).success)
  )
    throw new AppError('validation');
  const result = await saveCourseAttempt(
    ctx,
    row,
    { itemIndex, attemptId, previousAttemptId, response: answer.data },
    stepId,
  );
  return result.response;
}
