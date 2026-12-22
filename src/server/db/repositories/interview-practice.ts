import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { internetRole } from '../../domain/internet-role';
import type { ServiceContext } from '../../services/context';
import { interviews, personalMaterialItems, personalMaterials, qaItems } from '../schema';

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

export async function hasAnsweredInterviewQuestion(
  { db, ownerId }: ServiceContext,
  projectId: string,
  question: string,
) {
  const [match] = await db
    .select({ id: interviews.id })
    .from(interviews)
    .where(
      and(
        eq(interviews.ownerId, ownerId),
        eq(interviews.projectId, projectId),
        sql`exists (
        select 1 from jsonb_array_elements(${interviews.state}->'turns') as turns(turn)
        where turn->>'question' = ${question} and turn->>'answer' is not null
      )`,
      ),
    )
    .limit(1);
  return !!match;
}

/** Null is a prospective project and only accepts unrestricted materials. */
export async function activeInterviewMaterialItems(
  { db, ownerId }: ServiceContext,
  projectId: string | null,
  itemIds: string[],
) {
  if (!itemIds.length) return [];
  const rows = await db
    .select({
      itemId: personalMaterialItems.id,
      materialId: personalMaterials.id,
      focus: personalMaterialItems.focus,
      title: personalMaterials.title,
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
  return rows
    .filter(
      ({ title, focus }) =>
        internetRole(title.replace(/\.[^.]+$/, '').slice(0, 80)) !== 'outside' &&
        internetRole(focus) !== 'outside',
    )
    .map(({ itemId, materialId, focus }) => ({ itemId, materialId, focus }));
}

export async function routeAnswerIds(
  { db, ownerId }: ServiceContext,
  projectId: string,
  version: string,
) {
  const rows = await db
    .select({ ids: qaItems.answerUtteranceIds })
    .from(qaItems)
    .innerJoin(
      interviews,
      and(eq(interviews.id, qaItems.interviewId), eq(interviews.ownerId, ownerId)),
    )
    .where(
      and(
        eq(qaItems.ownerId, ownerId),
        eq(interviews.projectId, projectId),
        sql`${interviews.state}->>'roleVersion' = ${version}`,
      ),
    );
  return new Set(rows.flatMap((row) => row.ids));
}

// The recent-history window is for conversation variety. Do not count an older
// independently answered skill as unseen just because it has aged out of it.
export async function practicedRouteSkills(
  { db, ownerId }: ServiceContext,
  projectId: string,
  version: string,
) {
  const rows = await db
    .select({
      ids: sql<string[]>`array(
  select distinct skill from jsonb_array_elements(${interviews.state}->'turns') as t(turn)
  cross join lateral jsonb_array_elements_text(${interviews.state}->'plan'->((turn->>'mainIndex')::int)->'skillIds') as skills(skill)
  where turn->>'answer' is not null and turn->>'followUpIndex'='0'
    and turn->>'hintLevel' is null and turn->>'recovery' is null
 )`,
    })
    .from(interviews)
    .where(
      and(
        eq(interviews.ownerId, ownerId),
        eq(interviews.projectId, projectId),
        eq(interviews.source, 'mock'),
        isNotNull(interviews.endedAt),
        sql`${interviews.state}->>'roleVersion'=${version} and coalesce(${interviews.state}->'session'->>'round','') <> 'hr'`,
      ),
    );
  return new Set(rows.flatMap((r) => r.ids));
}
