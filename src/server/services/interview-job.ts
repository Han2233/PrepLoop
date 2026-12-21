import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import type { generateStructured } from '../ai';
import { readProjectRole } from './project-role';
import { readInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { JobFailure, type JobData } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { interviewTopicCriteria, runInterviewStep } from '../pipelines/interview-step';
import { persistTransition } from './interviews';

import { materialCandidates } from './personal-materials';
import { matchMaterialHints } from '../agents/planner/personal-materials';
import { materialHintSchema } from '../../lib/personal-materials';

const payload = interviewIds.extend({ version: z.int().positive() });
export function createInterviewHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, checkpoint, signal }) => {
    const parsed = payload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('interview_invalid_input', false);
    const { projectId, interviewId, version } = parsed.data;
    const row = await readInterview(ctx, projectId, interviewId);
    if (!row) throw new JobFailure('interview_missing', false);
    const done = { status: 'succeeded', step: 'saved', state: {} } as const;
    if (row.version !== version || row.endedAt) return done;
    const [role, resume, jd] = await Promise.all([
      readProjectRole(ctx, projectId, row.state.roleVersion),
      row.resumeId ? readDocument(ctx, projectId, 'resume', row.resumeId) : undefined,
      row.jdId ? readDocument(ctx, projectId, 'job_description', row.jdId) : undefined,
    ]);
    const callContext = { ...ctx, related: { type: 'interview', id: interviewId } };
    const topic = row.state.plan[row.state.mainIndex];
    let hints = z.array(materialHintSchema).max(2).optional().parse(job.state.personalReferences);
    if (
      !hints &&
      topic &&
      row.state.session?.round !== 'hr' &&
      !topic.practice?.personalSkillId &&
      row.state.status === 'asking' &&
      row.state.followUpIndex === 0 &&
      !row.state.retake
    ) {
      const target = [
        topic.focus,
        ...(topic.practice?.routeExercise ? [topic.practice.routeExercise] : []),
        ...interviewTopicCriteria(role, topic).map((c) => c.description),
      ].join(' ');
      hints = await matchMaterialHints(
        await materialCandidates(ctx, projectId, target),
        target,
        callContext,
        signal,
        generate,
      );
      await checkpoint({ step: 'asking', state: { personalReferences: hints } });
    }
    const next = await runInterviewStep(
      row.state,
      role,
      { resume: resume?.text ?? '', job_description: jd?.text ?? '' },
      callContext,
      signal,
      generate,
      hints,
    );
    const state: JobData = hints?.length ? { personalReferences: hints } : {};
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: 'saved', state }, db);
      const current = next.turns.at(-1);
      if (next.session?.minutes && next.turns.length > row.state.turns.length && current)
        current.presentedAt = new Date().toISOString();
      await persistTransition({ ...ctx, db }, row, next);
    });
    return { ...done, state };
  };
}
