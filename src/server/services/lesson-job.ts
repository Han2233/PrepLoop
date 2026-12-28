import { and, eq } from 'drizzle-orm';
import { lessonClock, leaseMs, v2LessonLeaseMs } from './lesson-timing';
import type { Lesson } from '../../lib/lesson';
import type { generateStructured } from '../ai';
import { isPersonalKeyErrorCode } from '../../lib/deepseek-key';
import { ModelCallError } from '../ai/types';
import type { LessonV2Format } from '../agents/tutor/compose-v2';
import { lessons } from '../db/schema';
import { AppError } from '../errors';
import { JobLeaseLost } from '../jobs/queue';
import { JobFailure, type JobProgress } from '../jobs/types';
import { getEnv } from '../env';
import type { JobHandler } from '../jobs/worker';
import {
  hasPublishableReview,
  lessonPreview,
  LessonQualityError,
  PracticeDeferred,
  lessonProgressSchema,
  planCheckpointSchema,
  runLesson,
} from '../pipelines/lesson';
import { runV2LessonPipeline } from '../pipelines/lesson/v2-pipeline';
import { counters, lessonDiagnostics } from '../pipelines/lesson/diagnostics';
import { routeRefreshStatus } from './project-refresh';
import { lessonPrepJobType, lessonJobPayload, readLesson, resolveLesson } from './lessons';

export interface LessonHandlerOptions {
  pipeline?: 'v1' | 'v2';
  format?: LessonV2Format;
  sanityTimeoutMs?: number;
}

function wrapWithLease(handler: JobHandler, timeoutMs: number): JobHandler {
  return async (execution) => {
    const lease = execution.signal;
    lease.throwIfAborted();
    // Each worker claim, including an explicit resume, starts a new deadline.
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([lease, deadline]);
    // Release the worker even if a provider ignores cancellation. Late work cannot
    // checkpoint or publish once the signal has fired.
    const onAbort = Promise.withResolvers<never>();
    const stop = () => onAbort.reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    try {
      return await Promise.race([handler({ ...execution, signal }), onAbort.promise]);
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

/**
 * Fast PrepLoop v2.0 lesson job handler: runs the 2-call interactive pipeline
 * (compose + optional sanity check) or 1-call drill_card kill-switch under a 90s lease,
 * persisting `v2` metadata inside the existing `lessons.content` JSONB column.
 */
export function createV2LessonHandler(
  generate?: typeof generateStructured,
  options: Omit<LessonHandlerOptions, 'pipeline'> = {},
): JobHandler {
  const processV2Lesson: JobHandler = async ({ ctx, job, signal, checkpoint }) => {
    const parsed = lessonJobPayload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('lesson_invalid_input', false);
    const { projectId, source, basis } = parsed.data;
    const saved = { step: 'saved', state: { lessonId: job.id } };

    const [existing] = await ctx.db
      .select({ id: lessons.id })
      .from(lessons)
      .where(
        and(
          eq(lessons.ownerId, ctx.ownerId),
          eq(lessons.projectId, projectId),
          eq(lessons.id, job.id),
        ),
      )
      .limit(1);
    if (existing)
      return { status: 'succeeded', step: 'saved', state: { ...job.state, lessonId: job.id } };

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
        'documents' in parsed.data ? parsed.data.documents : undefined,
      );
      signal.throwIfAborted();
      const inputsMatch = parsed.data.sourceHash
        ? resolved.sourceHash === parsed.data.sourceHash
        : resolved.basis === basis;
      if (!inputsMatch || ((parsed.data.version ?? 1) >= 4 && resolved.basis !== basis))
        throw new JobFailure('lesson_inputs_changed', false);

      const checkPreparation = async (scope: typeof ctx) => {
        if (job.type !== lessonPrepJobType) return;
        if (
          (await routeRefreshStatus(scope, projectId)) ||
          (await resolveLesson(scope, projectId, source)).basis !== basis
        )
          throw new JobFailure('lesson_inputs_changed', false);
      };
      await checkPreparation(ctx);

      const result = await runV2LessonPipeline(
        resolved.input,
        {
          ...ctx,
          expectedLessonProvider: resolved.provider,
          related: { type: 'lesson', id: job.id },
        },
        {
          format: options.format ?? getEnv().LESSON_FORMAT,
          sanityTimeoutMs: options.sanityTimeoutMs,
          signal,
          generate,
          checkpoint: async (step, state) => {
            signal.throwIfAborted();
            await checkpoint({ step, state: JSON.parse(JSON.stringify(state)) });
          },
        },
      );
      signal.throwIfAborted();

      const published = {
        ...saved,
        state: {
          ...saved.state,
          pipeline: 'v2',
          format: result.format,
          roleArchetype: result.roleArchetype,
          sanityOutcome: result.sanityOutcome,
        },
      };

      await ctx.db.transaction(async (db) => {
        signal.throwIfAborted();
        await checkPreparation({ ...ctx, db });
        await checkpoint(published, db);
        await db.insert(lessons).values({
          id: job.id,
          ownerId: ctx.ownerId,
          projectId,
          skillId: result.content.skillId,
          source,
          learningTaskId: resolved.taskId,
          roleConfigVersion: resolved.roleVersion,
          content: result.content as unknown as Lesson,
          retrieval: result.retrieval,
          promptRef: result.call.promptRef,
          model: result.call.responseModel ?? result.call.requestedModel,
          idempotencyKey: basis,
        });
        signal.throwIfAborted();
      });

      return { status: 'succeeded', ...published };
    } catch (error) {
      if (error instanceof ModelCallError && error.code === 'lesson_provider_changed')
        throw new JobFailure('lesson_inputs_changed', false);
      if (error instanceof AppError && !isPersonalKeyErrorCode(error.code))
        throw new JobFailure('lesson_source_missing', false);
      if (error instanceof ModelCallError)
        throw new JobFailure(
          'lesson_' + error.code,
          error.code === 'provider_error' &&
            (error.httpStatus === null || error.httpStatus === 429 || error.httpStatus >= 500),
        );
      throw error;
    }
  };

  return wrapWithLease(processV2Lesson, v2LessonLeaseMs);
}

export function createLessonHandler(
  generate?: typeof generateStructured,
  options: LessonHandlerOptions = {},
): JobHandler {
  if (options.pipeline === 'v2') return createV2LessonHandler(generate, options);
  const processLesson: JobHandler = async ({ ctx, job, signal, checkpoint }) => {
    const practiceDeadline = AbortSignal.timeout(leaseMs - 10000);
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
        'documents' in parsed.data ? parsed.data.documents : undefined,
      );
      signal.throwIfAborted();
      const inputsMatch = parsed.data.sourceHash
        ? resolved.sourceHash === parsed.data.sourceHash
        : resolved.basis === basis;
      if (!inputsMatch || ((parsed.data.version ?? 1) >= 4 && resolved.basis !== basis))
        throw new JobFailure('lesson_inputs_changed', false);
      // An advance job has no waiting reader. Never finish it against stale
      // project inputs or rely on an old pinned material snapshot.
      const checkPreparation = async (scope: typeof ctx) => {
        if (job.type !== lessonPrepJobType) return;
        if (
          (await routeRefreshStatus(scope, projectId)) ||
          (await resolveLesson(scope, projectId, source)).basis !== basis
        )
          throw new JobFailure('lesson_inputs_changed', false);
      };
      await checkPreparation(ctx);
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
      let lastValid: JobProgress = resumed
        ? { step: stage, state: job.state }
        : { step: 'generating', state: {} };
      if (!resumed) await checkpoint(lastValid);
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
        practiceOutcome,
        retrieval,
        sourceSelection,
        reference,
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
          expectedLessonProvider: resolved.provider,
          onLessonAttempt: timing.record,
          onLessonAuditAttempt: (event) => {
            counts.audits.push(event);
            if (counts.audits.length > 48) counts.audits.shift();
          },
          beforeCall: (purpose) => {
            if (!timing.canStart(purpose)) {
              if (
                ['lesson.transfer', 'lesson.solve_choice', 'lesson.check_choice'].includes(purpose)
              )
                throw new PracticeDeferred();
              throw new JobFailure('lesson_timeout', false);
            }
          },
          onLessonIssue: (kind, locations) => {
            counts[kind]++;
            for (const at of locations) counts.schemaAt[at] = (counts.schemaAt[at] ?? 0) + 1;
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
          const ready = !!lessonPreview(
            step,
            state,
            'staged' in parsed.data && !!parsed.data.staged,
            getEnv().LESSON_CLAIM_CHECK === 'true',
          );
          const next: JobProgress = {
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
          };
          await checkpoint(next);
          lastValid = next;
          stage = step;
        },
        resolved.candidates,
        resolved.publicCandidates,
        (parsed.data.version ?? 1) >= 4,
        'staged' in parsed.data && parsed.data.staged,
        getEnv().LESSON_INDEPENDENT_CHECK === 'true',
        getEnv().LESSON_CLAIM_CHECK === 'true',
        getEnv().LESSON_AUDIT_SHADOW,
        practiceDeadline,
      ).catch(async (error: unknown) => {
        // Preserve only the previous validated checkpoint and anonymous
        // counters. A failed response must never replace reviewed data.
        if (
          (error instanceof ModelCallError ||
            error instanceof JobFailure ||
            (error instanceof AppError && isPersonalKeyErrorCode(error.code))) &&
          !signal.aborted
        ) {
          const prior = lastValid.state.diagnostics;
          const diagnostics =
            prior && typeof prior === 'object' && !Array.isArray(prior) ? prior : {};
          const blocked = counts.audits.some(
            (a) => a.outcome === 'failed' && a.rules.includes('conflict'),
          );
          await checkpoint({
            step: blocked ? 'review_failed' : lastValid.step,
            state: {
              ...lastValid.state,
              diagnostics: { ...diagnostics, counts, timing: timing.snapshot() },
            },
          });
          if (blocked) throw new LessonQualityError('Conflicting audit retry.');
        }
        throw error;
      });
      signal.throwIfAborted();
      const published = {
        ...saved,
        state: {
          ...saved.state,
          diagnostics: JSON.parse(
            JSON.stringify({
              ...lessonDiagnostics(
                {
                  initial,
                  audit,
                  revisions,
                  widget,
                  widgetReview,
                  detached,
                  plan,
                  transfer,
                  choiceCheck,
                },
                counts,
              ),
              practiceOutcome,
              timing: timing.snapshot(),
            }),
          ),
          ...(reference && { reference }),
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
        await checkPreparation({ ...ctx, db });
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
      if (error instanceof ModelCallError && error.code === 'lesson_provider_changed')
        throw new JobFailure('lesson_inputs_changed', false);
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

  return wrapWithLease(processLesson, leaseMs);
}
