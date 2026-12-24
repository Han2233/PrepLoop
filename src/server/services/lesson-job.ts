import { lessonClock } from './lesson-timing';
import { openingReady } from '../agents/tutor/opening';
import { criteriaCovered } from '../domain/lesson-review';
import type { generateStructured } from '../ai';
import { isPersonalKeyErrorCode } from '../../lib/deepseek-key';
import { ModelCallError } from '../ai/types';
import { lessons } from '../db/schema';
import { AppError } from '../errors';
import { JobLeaseLost } from '../jobs/queue';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import {
  hasPublishableReview,
  LessonQualityError,
  lessonProgressSchema,
  planCheckpointSchema,
  runLesson,
} from '../pipelines/lesson';
import { counters, lessonDiagnostics } from '../pipelines/lesson/diagnostics';
import { lessonJobPayload, readLesson, resolveLesson } from './lessons';

export function createLessonHandler(generate?: typeof generateStructured): JobHandler {
  const processLesson: JobHandler = async ({ ctx, job, signal, checkpoint }) => {
    const parsed = lessonJobPayload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('lesson_invalid_input', false);
    const { projectId, source, basis } = parsed.data;
    const saved = { step: 'saved', state: { lessonId: job.id } };
    if (await readLesson(ctx, projectId, job.id))
      return { status: 'succeeded', step: 'saved', state: { ...job.state, lessonId: job.id } };
    let stage = job.step;
    try {
      const resolved = await resolveLesson(
        ctx,
        projectId,
        source,
        parsed.data.version ?? 1,
        'previousLessonId' in parsed.data ? parsed.data.previousLessonId : undefined,
        'materialCandidates' in parsed.data ? (parsed.data.materialCandidates ?? []) : [],
        parsed.data.version === 5 ? parsed.data.publicCandidates : undefined,
        parsed.data.roleVersion,
      );
      signal.throwIfAborted();
      const inputsMatch = parsed.data.sourceHash
        ? resolved.sourceHash === parsed.data.sourceHash
        : resolved.basis === basis;
      if (!inputsMatch || ((parsed.data.version ?? 1) >= 4 && resolved.basis !== basis))
        throw new JobFailure('lesson_inputs_changed', false);
      const reviewed =
        job.step === 'review_failed' ? lessonProgressSchema.safeParse(job.state) : undefined;
      const resumed = ['auditing', 'revising', 'publishing', 'checking_practice'].includes(job.step)
        ? lessonProgressSchema.parse(job.state)
        : // A saved draft can only resume publication if no substantive finding remains.
          reviewed?.success && hasPublishableReview(reviewed.data)
          ? reviewed.data
          : job.step === 'generating' && job.state.plan
            ? planCheckpointSchema.parse(job.state)
            : undefined;
      if (!resumed) await checkpoint({ step: 'generating', state: {} });
      const prior = job.state.diagnostics;
      const counts = counters.parse(
        resumed && prior && typeof prior === 'object' && 'counts' in prior ? prior.counts : {},
      );
      if (resumed) counts.resumes++;
      const timing = lessonClock(
        resumed && prior && typeof prior === 'object' && 'timing' in prior
          ? prior.timing
          : undefined,
      );
      const {
        content,
        retrieval,
        sourceSelection,
        call,
        initial,
        widget,
        widgetReview,
        detached,
        audit,
        finalAudit,
        revisions,
        plan,
        transfer,
        solution,
        choiceCheck,
        openingCall,
        openingReview,
      } = await runLesson(
        resolved.input,
        {
          ...ctx,
          onLessonAttempt: timing.record,
          onLessonIssue: (kind) => {
            counts[kind]++;
          },
          related: { type: 'lesson', id: job.id },
        },
        signal,
        generate,
        resumed,
        async (step, state) => {
          // Some optional presentation fields normalize to undefined when the model sends
          // an invalid cue. The persisted checkpoint represents their absence in JSON.
          signal.throwIfAborted();
          const current =
            'initial' in state ? (state.revisions?.at(-1) ?? state).audit?.output : undefined;
          const ready =
            step === 'generating' || (step === 'auditing' && !current)
              ? !!state.openingAudit && openingReady(state.openingAudit.output)
              : (step === 'publishing' || step === 'checking_practice') &&
                !!current &&
                !current.moreIssues &&
                !current.edits.length &&
                criteriaCovered(current);
          await checkpoint({
            step,
            state: JSON.parse(
              JSON.stringify({
                ...state,
                diagnostics: {
                  ...lessonDiagnostics(state, counts),
                  timing: timing.snapshot(ready),
                },
              }),
            ),
          });
          stage = step;
        },
        resolved.candidates,
        resolved.publicCandidates,
        (parsed.data.version ?? 1) >= 4,
        'staged' in parsed.data && parsed.data.staged,
      );
      signal.throwIfAborted();
      const published = {
        ...saved,
        state: {
          ...saved.state,
          diagnostics: JSON.parse(
            JSON.stringify({
              ...lessonDiagnostics(
                { initial, audit, revisions, widget, widgetReview, detached },
                counts,
              ),
              timing: timing.snapshot(),
            }),
          ),
          ...(widgetReview && { widgetReview }),
          ...(detached && { detached }),
          initial,
          audit,
          finalAudit,
          revisions,
          ...(widget && { widget }),
          ...(sourceSelection && { sourceSelection }),
          ...(plan && { plan }),
          ...(transfer && { transfer }),
          ...(solution && { solution }),
          ...(choiceCheck && { choiceCheck }),
          ...(openingCall && { openingCall }),
          ...(openingReview && { openingReview }),
        },
      };
      await ctx.db.transaction(async (db) => {
        signal.throwIfAborted();
        await checkpoint(published, db);
        await db.insert(lessons).values({
          id: job.id,
          ownerId: ctx.ownerId,
          projectId,
          skillId: content.skillId,
          source,
          learningTaskId: resolved.taskId,
          roleConfigVersion: resolved.roleVersion,
          content,
          retrieval,
          promptRef: call.promptRef,
          model: call.responseModel ?? call.requestedModel,
          idempotencyKey: basis,
        });
        signal.throwIfAborted();
      });
      return { status: 'succeeded', ...published };
    } catch (error) {
      if (error instanceof LessonQualityError) throw new JobFailure('lesson_quality_review', false);
      if (error instanceof AppError && !isPersonalKeyErrorCode(error.code))
        throw new JobFailure('lesson_source_missing', false);
      if (error instanceof ModelCallError)
        throw new JobFailure(
          'lesson_' + error.code,
          (error.code === 'provider_error' &&
            (error.httpStatus === null || error.httpStatus === 429 || error.httpStatus >= 500)) ||
            ((stage === 'auditing' || stage === 'revising' || stage === 'checking_practice') &&
              (error.code === 'truncated' || error.code === 'invalid_schema')),
        );
      throw error;
    }
  };

  return async (execution) => {
    const lease = execution.signal;
    lease.throwIfAborted();
    // Each worker claim, including an explicit resume, starts a new deadline.
    const deadline = AbortSignal.timeout(6 * 60_000);
    const signal = AbortSignal.any([lease, deadline]);
    // Release the worker even if a provider ignores cancellation. Late work cannot
    // checkpoint or publish once the signal has fired.
    const onAbort = Promise.withResolvers<never>();
    const stop = () => onAbort.reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    try {
      return await Promise.race([processLesson({ ...execution, signal }), onAbort.promise]);
    } catch (error) {
      lease.throwIfAborted();
      if (error instanceof JobLeaseLost) throw error;
      if (deadline.aborted) throw new JobFailure('lesson_timeout', false);
      throw error;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  };
}
