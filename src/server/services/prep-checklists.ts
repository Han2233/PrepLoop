import { createHash } from 'node:crypto';
import { z } from 'zod';
import { plannerPrompt } from '../agents/planner/prompts';
import { listRoleIds, loadRoleConfig } from '../content/load-role-config';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { readPrepChecklist, type ChecklistBasis } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export const prepJobType = 'planner.prepare';
export const basisSchema = z.strictObject({
  projectId: z.uuid(),
  resumeId: z.uuid(),
  jdId: z.uuid(),
  roleConfigVersion: z.string().min(1),
  promptVersion: z.string().min(1),
});
type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;

function currentBasis(project: Project, roleVersion?: string): ChecklistBasis | null {
  if (!project.currentResumeId || !project.currentJdId || !roleVersion) return null;
  return {
    projectId: project.id,
    resumeId: project.currentResumeId,
    jdId: project.currentJdId,
    roleConfigVersion: roleVersion,
    promptVersion: plannerPrompt.version,
  };
}

function basisKey(basis: ChecklistBasis) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        basis.projectId,
        basis.resumeId,
        basis.jdId,
        basis.roleConfigVersion,
        basis.promptVersion,
      ]),
    )
    .digest('hex');
}

export async function preparationView(ctx: ServiceContext, project: Project, roleVersion?: string) {
  const basis = currentBasis(project, roleVersion);
  // A worker commits the list before acknowledging success. Read in this order so that
  // a successful status cannot be paired with a list snapshot taken before that commit.
  const job = basis ? await findJobByKey(ctx, prepJobType, basisKey(basis)) : null;
  const checklist = await readPrepChecklist(ctx, project.id, basis ?? undefined);
  const isCurrent =
    !!basis &&
    !!checklist &&
    checklist.resumeId === basis.resumeId &&
    checklist.jdId === basis.jdId &&
    checklist.roleConfigVersion === basis.roleConfigVersion &&
    checklist.promptVersion === basis.promptVersion;
  return { checklist, job, isCurrent };
}

export async function requestPreparation(
  ctx: ServiceContext,
  projectId: string,
  expected: Pick<ChecklistBasis, 'resumeId' | 'jdId' | 'roleConfigVersion'>,
  retryId?: string,
) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  if (!(await listRoleIds()).includes(project.roleId)) throw new AppError('role_unavailable');
  const role = await loadRoleConfig(project.roleId);
  const basis = currentBasis(project, role.version);
  if (!basis) throw new AppError('prep_missing_documents');
  if (
    basis.resumeId !== expected.resumeId ||
    basis.jdId !== expected.jdId ||
    basis.roleConfigVersion !== expected.roleConfigVersion
  )
    throw new AppError('conflict');
  const id = await enqueueJob(ctx, {
    type: prepJobType,
    idempotencyKey: basisKey(basis),
    payload: { ...basis },
    maxAttempts: 2,
  });
  if (retryId === id) await retryFailedJob(ctx, prepJobType, id);
  return id;
}
