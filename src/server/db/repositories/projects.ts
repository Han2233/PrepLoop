import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { projects, projectRouteVersions } from '../schema';

const listFields = {
  id: projects.id,
  title: projects.title,
  roleLabel: projects.roleLabel,
  roleId: projects.roleId,
  updatedAt: projects.updatedAt,
  currentResumeId: projects.currentResumeId,
  currentJdId: projects.currentJdId,
};

export function findOwnerProjects({ db, ownerId }: ServiceContext) {
  return db
    .select({
      ...listFields,
      // A goal-first project whose route is still being planned (O1-19).
      planning: sql<boolean>`${projects.intakeGoal} is not null and ${projects.intakeSnapshot} is null`,
    })
    .from(projects)
    .where(and(eq(projects.ownerId, ownerId), isNull(projects.archivedAt)))
    .orderBy(desc(projects.updatedAt), projects.id);
}

export function projectScope(ownerId: string, projectId: string) {
  return and(
    eq(projects.ownerId, ownerId),
    eq(projects.id, projectId),
    isNull(projects.archivedAt),
  );
}

export async function readProject(
  { db, ownerId }: ServiceContext,
  projectId: string,
  lock = false,
) {
  const query = db
    .select({
      ...listFields,
      intakeGoal: projects.intakeGoal,
      intakeSnapshot: projects.intakeSnapshot,
      materialTopics: projects.materialTopics,
      roleConfigVersion: projects.roleConfigVersion,
    })
    .from(projects)
    .where(projectScope(ownerId, projectId));
  const [project] = await (lock ? query.for('update') : query);
  return project;
}

export async function insertProject(
  { db, ownerId }: ServiceContext,
  data: Pick<
    typeof projects.$inferInsert,
    'id' | 'title' | 'roleId' | 'roleConfigVersion' | 'intakeGoal'
  >,
) {
  const [newProject] = await db
    .insert(projects)
    .values({ ...data, ownerId })
    .onConflictDoNothing({ target: projects.id })
    .returning({ id: projects.id });
  return newProject;
}

export async function archiveProjectRoute(
  { db, ownerId }: ServiceContext,
  project: NonNullable<Awaited<ReturnType<typeof readProject>>>,
) {
  if (!project.intakeSnapshot) return;
  await db.insert(projectRouteVersions).values({
    ownerId,
    projectId: project.id,
    roleConfigVersion: project.roleConfigVersion,
    intakeSnapshot: project.intakeSnapshot,
    materialTopics: project.materialTopics,
  });
}

export async function archivedProjectRoute(
  { db, ownerId }: ServiceContext,
  projectId: string,
  roleVersion: string,
) {
  const versions = projectRouteVersions;
  const [row] = await db
    .select({ intakeSnapshot: versions.intakeSnapshot, materialTopics: versions.materialTopics })
    .from(versions)
    .where(
      and(
        eq(versions.ownerId, ownerId),
        eq(versions.projectId, projectId),
        eq(versions.roleConfigVersion, roleVersion),
      ),
    );
  return row;
}
