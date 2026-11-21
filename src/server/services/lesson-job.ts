import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import { lessons } from '../db/schema';
import { AppError } from '../errors';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { runLesson } from '../pipelines/lesson';
import { lessonJobPayload, readLesson, resolveLesson } from './lessons';

export function createLessonHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const parsed = lessonJobPayload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('lesson_invalid_input', false);
    const { projectId, source, basis } = parsed.data;
    const saved = { step: 'saved', state: { lessonId: job.id } };
    const done = { status: 'succeeded', ...saved } as const;
    if (await readLesson(ctx, projectId, job.id)) return done;
    try {
      const resolved = await resolveLesson(ctx, projectId, source);
      if (resolved.basis !== basis) throw new JobFailure('lesson_inputs_changed', false);
      await checkpoint({ step: 'generating', state: {} });
      const { content, call } = await runLesson(
        resolved.input,
        { ...ctx, related: { type: 'lesson', id: job.id } },
        signal,
        generate,
      );
      await ctx.db.transaction(async (db) => {
        await checkpoint(saved, db);
        await db.insert(lessons).values({
          id: job.id,
          ownerId: ctx.ownerId,
          projectId,
          skillId: content.skillId,
          source,
          learningTaskId: resolved.taskId,
          roleConfigVersion: resolved.roleVersion,
          content,
          retrieval: resolved.input.retrieval,
          promptRef: call.promptRef,
          model: call.responseModel ?? call.requestedModel,
          idempotencyKey: basis,
        });
      });
      return done;
    } catch (error) {
      if (error instanceof AppError) throw new JobFailure('lesson_source_missing', false);
      if (error instanceof ModelCallError)
        throw new JobFailure(
          'lesson_' + error.code,
          error.code === 'provider_error' &&
            (error.httpStatus === null || error.httpStatus === 429 || error.httpStatus >= 500),
        );
      throw error;
    }
  };
}
