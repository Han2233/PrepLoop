import { plannerPrompt } from '../agents/planner/prompts';
import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import { listRoleIds, loadRoleConfig } from '../content/load-role-config';
import { hasSavedChecklist, insertPrepChecklist } from '../db/repositories/prep-checklists';
import { readDocument } from '../db/repositories/project-documents';
import { readProject } from '../db/repositories/projects';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { prepareChecklist } from '../pipelines/prepare-checklist';
import { basisSchema } from './prep-checklists';

export function createPrepHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const parsed = basisSchema.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('prep_invalid_inputs', false);
    const basis = parsed.data;
    const saved = { step: 'saved', state: { checklistId: job.id } };
    const outcome = { ...saved, status: 'succeeded' } as const;
    if (await hasSavedChecklist(ctx, basis.projectId, job.id)) return outcome;
    const [project, resume, jd] = await Promise.all([
      readProject(ctx, basis.projectId),
      readDocument(ctx, basis.projectId, 'resume', basis.resumeId),
      readDocument(ctx, basis.projectId, 'job_description', basis.jdId),
    ]);
    if (!project || !resume || !jd) throw new JobFailure('prep_missing_documents', false);
    if (!(await listRoleIds()).includes(project.roleId))
      throw new JobFailure('prep_version_changed', false);
    const role = await loadRoleConfig(project.roleId);
    if (role.version !== basis.roleConfigVersion || plannerPrompt.version !== basis.promptVersion)
      throw new JobFailure('prep_version_changed', false);
    await checkpoint({ step: 'planning', state: {} });
    try {
      const plan = await prepareChecklist(
        role,
        { resume: resume.text, job_description: jd.text },
        await loadKnowledgeCards(role),
        { ...ctx, related: { type: 'prep_checklist', id: job.id } },
        signal,
        generate,
      );
      signal.throwIfAborted();
      await ctx.db.transaction(async (tx) => {
        await checkpoint(saved, tx);
        await insertPrepChecklist({ ...ctx, db: tx }, basis, job.id, plan.items, plan);
      });
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      if (error.code === 'truncated') throw new JobFailure('prep_truncated', false);
      if (error.code === 'provider_error')
        throw new JobFailure(
          'prep_provider_error',
          error.httpStatus === null || error.httpStatus === 429 || error.httpStatus >= 500,
        );
      throw new JobFailure('prep_invalid_output', false);
    }
    return outcome;
  };
}
