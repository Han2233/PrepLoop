import { and, eq } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { mediaAssets, projects } from '../schema';

export async function findOwnedProject(ctx: ServiceContext, projectId: string) {
  const [project] = await ctx.db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.ownerId, ctx.ownerId)));
  return project;
}

export async function findMediaAsset(ctx: ServiceContext, assetId: string) {
  const [asset] = await ctx.db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.ownerId, ctx.ownerId)));
  return asset;
}

export async function insertMediaAsset(
  ctx: ServiceContext,
  media: Omit<typeof mediaAssets.$inferInsert, 'ownerId'>,
) {
  await ctx.db.insert(mediaAssets).values({ ...media, ownerId: ctx.ownerId });
}
