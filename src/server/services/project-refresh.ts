import { findJobByKey } from '../db/repositories/jobs';
import { readProject } from '../db/repositories/projects';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export const intakeJobType = 'project.intake';
type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;

function refreshKey(project: Project) {
  return [project.id, 'refresh', project.currentResumeId ?? '-', project.currentJdId ?? '-'].join(
    '/',
  );
}

// The document pointer and refresh request commit together. Catalog-only projects keep their
// explicitly selected role. They have no generated route to replace.
export async function queueRouteRefresh(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project || project.intakeGoal === null) return;
  await enqueueJob(ctx, {
    type: intakeJobType,
    idempotencyKey: refreshKey(project),
    payload: {
      projectId,
      resumeId: project.currentResumeId,
      jdId: project.currentJdId,
      refresh: true,
    },
    maxAttempts: 2,
  });
}

async function pendingRefresh(ctx: ServiceContext, project: Project) {
  if (project.intakeGoal === null || (!project.currentJdId && !project.currentResumeId))
    return null;
  const job = await findJobByKey(ctx, intakeJobType, refreshKey(project));
  return job?.status === 'succeeded' ? null : job;
}

export async function routeRefreshStatus(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  return project ? pendingRefresh(ctx, project) : null;
}

// Call inside the transaction creating a new session. A refresh or edit that wins the
// row lock must invalidate a previously read pair of materials and route.
export async function assertRouteCurrent(ctx: ServiceContext, expected: Project) {
  const project = await readProject(ctx, expected.id, true);
  if (!project) throw new AppError('project_not_found');
  if (
    project.currentJdId !== expected.currentJdId ||
    project.currentResumeId !== expected.currentResumeId ||
    project.roleConfigVersion !== expected.roleConfigVersion ||
    (project.intakeGoal !== null && !project.intakeSnapshot) ||
    (await pendingRefresh(ctx, project))
  )
    throw new AppError('conflict');
}
