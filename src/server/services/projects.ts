import type { z } from 'zod';
import { projectIdSchema, projectInputSchema } from '../../lib/project-documents';
import { listRoleIds, loadRoleConfig } from '../content/load-role-config';
import { currentDocumentSummaries } from '../db/repositories/project-documents';
import { insertProject, readProject } from '../db/repositories/projects';
import { AppError } from '../errors';
import type { ServiceContext } from './context';

export { findOwnerProjects as listProjects } from '../db/repositories/projects';

export async function projectRoles() {
  return Promise.all(
    (await listRoleIds()).map(async (roleId) => {
      const role = await loadRoleConfig(roleId);
      return {
        id: role.roleId,
        name: role.name,
        version: role.version,
        topics: role.skills.slice(0, 3).map((area) => area.title),
      };
    }),
  );
}

export async function createProject(
  ctx: ServiceContext,
  id: string,
  input: z.infer<typeof projectInputSchema>,
) {
  projectIdSchema.parse(id);
  const { title, roleId } = projectInputSchema.parse(input);
  if (!(await listRoleIds()).includes(roleId)) throw new AppError('role_unavailable');
  const role = await loadRoleConfig(roleId);
  const created = await insertProject(ctx, { id, title, roleId, roleConfigVersion: role.version });
  if (created) return created;
  const existing = await readProject(ctx, id);
  if (!existing) throw new AppError('project_not_found');
  if (existing.title !== title || existing.roleId !== roleId) throw new AppError('conflict');
  return { id: existing.id };
}

export async function projectOverview(ctx: ServiceContext, projectId: string) {
  const project = await readProject(ctx, projectId);
  if (!project) return null;
  const ids = [project.currentResumeId, project.currentJdId].filter(
    (id): id is string => id !== null,
  );
  return { project, documents: await currentDocumentSummaries(ctx, projectId, ids) };
}
