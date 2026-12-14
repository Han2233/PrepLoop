import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { interviews, personalMaterialItems, personalMaterials } from '../schema';

export async function recentMockInterviews({ db, ownerId }: ServiceContext, projectId: string) {
  return db
    .select({ state: interviews.state, endedAt: interviews.endedAt })
    .from(interviews)
    .where(
      and(
        eq(interviews.ownerId, ownerId),
        eq(interviews.projectId, projectId),
        eq(interviews.source, 'mock'),
        isNotNull(interviews.endedAt),
      ),
    )
    .orderBy(desc(interviews.endedAt), desc(interviews.id))
    .limit(24);
}

/** Null is a prospective project and only accepts unrestricted materials. */
export async function activeInterviewMaterialItems(
  { db, ownerId }: ServiceContext,
  projectId: string | null,
  itemIds: string[],
) {
  if (!itemIds.length) return [];
  return db
    .select({
      itemId: personalMaterialItems.id,
      materialId: personalMaterials.id,
      focus: personalMaterialItems.focus,
    })
    .from(personalMaterialItems)
    .innerJoin(
      personalMaterials,
      and(
        eq(personalMaterials.id, personalMaterialItems.materialId),
        eq(personalMaterials.ownerId, ownerId),
      ),
    )
    .where(
      and(
        eq(personalMaterialItems.ownerId, ownerId),
        inArray(personalMaterialItems.id, itemIds),
        eq(personalMaterials.enabled, true),
        isNotNull(personalMaterials.readyAt),
        projectId
          ? or(isNull(personalMaterials.projectId), eq(personalMaterials.projectId, projectId))
          : isNull(personalMaterials.projectId),
        eq(personalMaterialItems.enabled, true),
        ne(personalMaterialItems.kind, 'recollection'),
      ),
    );
}
