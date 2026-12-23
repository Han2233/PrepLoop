import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import type { generateStructured } from '../ai';
import { readProjectRole } from './project-role';
import { readInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { JobFailure, type JobData } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import {
  interviewTopicCriteria,
  recoverTimedOutMain,
  runInterviewStep,
} from '../pipelines/interview-step';
import { advanceInterview } from '../domain/interview-state';
import { ModelCallError } from '../ai/types';
import { checkMaterial } from '../agents/interviewer';
import { tryPreparedQuestion } from './interview-preview';
import { persistTransition } from './interviews';

import { materialCandidates } from './personal-materials';
import { matchMaterialHints } from '../agents/planner/personal-materials';
import { materialHintSchema } from '../../lib/personal-materials';

const payload = interviewIds.extend({ version: z.int().positive() });
export function createInterviewHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, checkpoint, signal: lease, queueMs }) => {
    const parsed = payload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('interview_invalid_input', false);
    const { projectId, interviewId, version } = parsed.data;
    const row = await readInterview(ctx, projectId, interviewId);
    if (!row) throw new JobFailure('interview_missing', false);
    const done = { status: 'succeeded', step: 'saved', state: {} } as const;
    if (row.version !== version || row.endedAt) return done;
    const session = row.state.session;
    const previous = row.state.turns.at(-1);
    // Both steps share the same model time budget. A recovery attempt has its own window.
    const budget = session
      ? AbortSignal.timeout(
          Math.max(
            1,
            24000 -
              (row.state.status === 'asking' && !job.state.freshBudget
                ? (previous?.decisionMs ?? 0)
                : 0),
          ),
        )
      : undefined;
    const signal = budget ? AbortSignal.any([lease, budget]) : lease;
    const started = Date.now();
    const [role, resume, jd] = await Promise.all([
      readProjectRole(ctx, projectId, row.state.roleVersion, !!row.state.materialInterview),
      row.resumeId ? readDocument(ctx, projectId, 'resume', row.resumeId) : undefined,
      row.jdId ? readDocument(ctx, projectId, 'job_description', row.jdId) : undefined,
    ]);
    const diagnostics: JobData = {
      ...(queueMs !== undefined && { queueMs }),
      ...(job.state.timeoutRetry === true && { timeoutRetry: true }),
    };
    const observe = (reason: string) => {
      diagnostics.preview = reason;
    };
    const issues: string[] = [];
    const callContext = {
      ...ctx,
      onInterviewIssue: (category: string) => {
        issues.push(category);
      },
      related: { type: 'interview', id: interviewId },
    };
    const topic = row.state.plan[row.state.mainIndex];
    let hints = z.array(materialHintSchema).max(2).optional().parse(job.state.personalReferences);
    const documents = { resume: resume?.text ?? '', job_description: jd?.text ?? '' };
    let next;
    let matchingPersonalMaterial = false;
    try {
      if (
        !hints &&
        topic &&
        row.state.session?.round !== 'hr' &&
        !topic.practice?.personalSkillId &&
        row.state.status === 'asking' &&
        row.state.followUpIndex === 0 &&
        !row.state.retake &&
        !row.state.materialInterview
      ) {
        const target = [
          topic.focus,
          ...(topic.practice?.routeExercise ? [topic.practice.routeExercise] : []),
          ...interviewTopicCriteria(role, topic).map((c) => c.description),
        ].join(' ');
        const candidates = await materialCandidates(ctx, projectId, target);
        matchingPersonalMaterial = candidates.length > 0;
        hints = await matchMaterialHints(candidates, target, callContext, signal, generate);
        await checkpoint({ step: 'asking', state: { ...job.state, personalReferences: hints } });
      }
      // The preview may have finished between the decision and the foreground claim.
      const ready =
        session && row.state.status === 'asking' && !hints?.length
          ? await tryPreparedQuestion(ctx, row, row.state, role, observe, signal)
          : undefined;
      next =
        ready ??
        (await runInterviewStep(row.state, role, documents, callContext, signal, generate, hints));
      if (session && row.state.status === 'deciding' && next.status === 'asking') {
        next.turns.at(-1)!.decisionMs = Date.now() - started;
        if (next.followUpIndex > 0) next = advanceInterview(next, { type: 'present_follow_up' });
        else next = (await tryPreparedQuestion(ctx, row, next, role, observe)) ?? next;
      }
    } catch (error) {
      lease.throwIfAborted();
      const exceededBudget =
        budget?.aborted &&
        (error === budget.reason ||
          (error instanceof Error && error.name === 'AbortError') ||
          (error instanceof ModelCallError && error.code === 'cancelled'));
      if (!exceededBudget) {
        if (session && error instanceof ModelCallError)
          throw new JobFailure('interview_' + error.code, false);
        throw error;
      }
      diagnostics.waitTimeout = true;
      if (!hints?.length && !matchingPersonalMaterial) {
        next =
          (await tryPreparedQuestion(ctx, row, row.state, role, observe)) ??
          recoverTimedOutMain(row.state, role, documents);
      }
      if (!next) {
        // The same version remains pending, including any answer and committed decision.
        if (job.attempts < 2) {
          await checkpoint({
            step: job.step,
            state: {
              ...job.state,
              ...diagnostics,
              freshBudget: true,
              timeoutRetry: true,
              ...(hints && { personalReferences: hints }),
            },
          });
          throw new JobFailure('interview_wait_timeout', true);
        }
        throw new JobFailure('interview_wait_timeout', false);
      }
    }
    // A saved task is an alternative input, not proof that the new question and material agree.
    const recovered = next.turns.at(-1);
    if (recovered?.recovery && recovered.material && next.turns.length > row.state.turns.length) {
      const assessment = await checkMaterial(
        recovered.question,
        recovered.material,
        callContext,
        lease,
        generate,
      );
      if (!assessment?.usable) {
        await checkpoint({ step: 'checking', state: { ...job.state, ...diagnostics, issues } });
        throw new JobFailure('interview_invalid_schema', !assessment && job.attempts < 2);
      }
      recovered.materialCheck = assessment;
    }
    const state: JobData = {
      ...(hints?.length && { personalReferences: hints }),
      ...(session && diagnostics),
      ...(issues.length && { issues }),
    };
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: 'saved', state }, db);
      const current = next.turns.at(-1);
      if (next.session && next.turns.length > row.state.turns.length && current) {
        if (next.session.minutes) {
          current.publishedAt = new Date().toISOString();
          current.presentedAt = current.publishedAt;
        }
        if (next.session.round !== 'hr') {
          // Local recovery did not pick a model target. Review may consider only the
          // applicable criteria for the planned topic, using the actual question and answer.
          const mainScope = current.recovery
            ? interviewTopicCriteria(role, next.plan[current.mainIndex]!).map(
                (criterion) => criterion.criterionId,
              )
            : current.targetCriterionIds;
          current.reviewScope =
            current.parentSeq === null ? mainScope : next.turns[current.parentSeq - 1]?.reviewScope;
        }
      }
      await persistTransition({ ...ctx, db }, row, next);
    });
    return { ...done, state };
  };
}
