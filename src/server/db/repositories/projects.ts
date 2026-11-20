import { desc, eq } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { projects } from '../schema';

export function findOwnerProjects({ db, ownerId }: ServiceContext) {
  return db
    .select({ id: projects.id, title: projects.title })
    .from(projects)
    .where(eq(projects.ownerId, ownerId))
    .orderBy(desc(projects.updatedAt), projects.id);
}
