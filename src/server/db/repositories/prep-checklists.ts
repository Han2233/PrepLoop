import { and, desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { checklistIdSchema, prepItemsSchema, type PrepItem } from '../../../lib/prep-checklist';
import type { ServiceContext } from '../../services/context';
import { llmCalls, prepChecklists as lists, projectDocuments, skillObservations } from '../schema';

export type ChecklistBasis = Pick<
  typeof lists.$inferSelect,
  'projectId' | 'resumeId' | 'jdId' | 'roleConfigVersion' | 'promptVersion'
>;

export async function readPrepChecklist(
  { db, ownerId }: ServiceContext,
  projectId: string,
  { current, id }: { current?: ChecklistBasis; id?: string } = {},
) {
  if (id !== undefined && !checklistIdSchema.safeParse(id).success) return null;
  const resume = alias(projectDocuments, 'resume');
  const jd = alias(projectDocuments, 'jd');
  const sameInputs = current
    ? and(
        eq(lists.resumeId, current.resumeId),
        eq(lists.jdId, current.jdId),
        eq(lists.roleConfigVersion, current.roleConfigVersion),
        eq(lists.promptVersion, current.promptVersion),
      )
    : undefined;
  const [row] = await db
    .select({
      id: lists.id,
      items: lists.items,
      resumeId: lists.resumeId,
      jdId: lists.jdId,
      resumeVersion: resume.versionNo,
      jdVersion: jd.versionNo,
      roleConfigVersion: lists.roleConfigVersion,
      promptVersion: lists.promptVersion,
      provider: llmCalls.provider,
      model: llmCalls.responseModel,
      requestedModel: llmCalls.requestedModel,
      promptRef: llmCalls.promptRef,
    })
    .from(lists)
    .innerJoin(
      resume,
      and(
        eq(resume.ownerId, ownerId),
        eq(resume.projectId, projectId),
        eq(resume.kind, 'resume'),
        eq(resume.id, lists.resumeId),
      ),
    )
    .innerJoin(
      jd,
      and(
        eq(jd.ownerId, ownerId),
        eq(jd.projectId, projectId),
        eq(jd.kind, 'job_description'),
        eq(jd.id, lists.jdId),
      ),
    )
    .innerJoin(llmCalls, and(eq(llmCalls.id, lists.llmCallId), eq(llmCalls.ownerId, ownerId)))
    .where(
      and(
        eq(lists.ownerId, ownerId),
        eq(lists.projectId, projectId),
        id !== undefined ? eq(lists.id, id) : undefined,
      ),
    )
    .orderBy(...(sameInputs ? [desc(sameInputs)] : []), desc(lists.createdAt), desc(lists.id))
    .limit(1);
  return row ? { ...row, items: prepItemsSchema.parse(row.items) } : null;
}

export async function hasSavedChecklist(
  { db, ownerId }: ServiceContext,
  projectId: string,
  id: string,
) {
  const [row] = await db
    .select({ id: lists.id })
    .from(lists)
    .where(and(eq(lists.ownerId, ownerId), eq(lists.projectId, projectId), eq(lists.id, id)));
  return !!row;
}

/** Called in the same transaction as the worker's ownership-checked checkpoint. */
export async function insertPrepChecklist(
  { db, ownerId }: ServiceContext,
  basis: ChecklistBasis,
  id: string,
  items: PrepItem[],
  generation: { invocationId: string; attempt: number },
) {
  const [call] = await db
    .select({ id: llmCalls.id })
    .from(llmCalls)
    .where(
      and(
        eq(llmCalls.ownerId, ownerId),
        eq(llmCalls.invocationId, generation.invocationId),
        eq(llmCalls.attempt, generation.attempt),
        eq(llmCalls.purpose, 'planner.prepare'),
        eq(llmCalls.status, 'succeeded'),
        eq(llmCalls.relatedId, id),
        eq(llmCalls.relatedType, 'prep_checklist'),
      ),
    );
  if (!call) throw new Error('Missing successful planner call for this checklist.');
  const checked = prepItemsSchema.parse(items);
  await db.insert(lists).values({ ...basis, id, ownerId, items: checked, llmCallId: call.id });
  const observations = checked.flatMap((item) =>
    item.evidence.map(({ source, quote }) => ({
      ownerId,
      projectId: basis.projectId,
      skillId: item.skillId,
      kind: source === 'resume' ? ('resume_claim' as const) : ('jd_requirement' as const),
      sourceType: 'project_document',
      sourceId: source === 'resume' ? basis.resumeId : basis.jdId,
      summary: quote,
    })),
  );
  if (observations.length)
    await db
      .insert(skillObservations)
      .values(observations)
      .onConflictDoNothing({
        target: [
          skillObservations.ownerId,
          skillObservations.projectId,
          skillObservations.skillId,
          skillObservations.kind,
          skillObservations.sourceType,
          skillObservations.sourceId,
        ],
      });
}
