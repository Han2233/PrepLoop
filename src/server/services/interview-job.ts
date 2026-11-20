import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import type { generateStructured } from '../ai';
import { loadRoleConfig } from '../content/load-role-config';
import { readInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { runInterviewStep } from '../pipelines/interview-step';
import { persistTransition } from './interviews';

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
      loadRoleConfig(row.state.roleId),
      row.resumeId ? readDocument(ctx, projectId, 'resume', row.resumeId) : undefined,
      row.jdId ? readDocument(ctx, projectId, 'job_description', row.jdId) : undefined,
    ]);
    const next = await runInterviewStep(
      row.state,
      role,
      { resume: resume?.text ?? '', job_description: jd?.text ?? '' },
      { ...ctx, related: { type: 'interview', id: interviewId } },
      signal,
      generate,
    );
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: 'saved', state: {} }, db);
      await persistTransition({ ...ctx, db }, row, next);
    });
    return done;
  };
}
