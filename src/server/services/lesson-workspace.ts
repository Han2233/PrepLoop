import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { lessonResponse, type LessonStepTarget } from '../../lib/lesson';
import { readProject } from '../db/repositories/projects';
import { jobs, lessonStepAnswers } from '../db/schema';
import { AppError } from '../errors';
import { classroomRecords, saveCourseAttempt } from './classroom';
import type { ServiceContext } from './context';
import { lessonJobPayload, lessonJobType, readLesson } from './lessons';

export async function lessonWorkspace(ctx: ServiceContext, projectId: string, lessonId: string) {
  const course = await readLesson(ctx, projectId, lessonId);
  if (course) {
    const [records, rows] = await Promise.all([
      classroomRecords(ctx, course),
      ctx.db
        .select({ stepId: lessonStepAnswers.stepId, response: lessonStepAnswers.response })
        .from(lessonStepAnswers)
        .where(
          and(eq(lessonStepAnswers.ownerId, ctx.ownerId), eq(lessonStepAnswers.lessonId, lessonId)),
        ),
    ]);
    return {
      ...records,
      kind: 'ready' as const,
      course,
      answers: Object.fromEntries(rows.map((row) => [row.stepId, row.response])),
    };
  }
  if (!(await readProject(ctx, projectId))) return null;
  const [job] = await ctx.db
    .select({ status: jobs.status, payload: jobs.payload, error: jobs.lastError })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, lessonId), eq(jobs.type, lessonJobType)));
  const input = lessonJobPayload.safeParse(job?.payload);
  if (!job || !input.success || input.data.projectId !== projectId) return null;
  return { kind: 'job' as const, status: job.status, error: job.error, source: input.data.source };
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
