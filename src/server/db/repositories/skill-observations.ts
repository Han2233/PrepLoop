import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ServiceContext } from '../../services/context';
import { skillObservations as observations } from '../schema';

export async function readSkillObservations(
  { db, ownerId }: ServiceContext,
  projectId: string,
  skillIds: string[],
) {
  if (!skillIds.length) return [];
  return db
    .select({
      id: observations.id,
      skillId: observations.skillId,
      kind: observations.kind,
      verdict: observations.verdict,
      issueType: observations.issueType,
      answeredAt: observations.answeredAt,
      summary: observations.summary,
      createdAt: observations.createdAt,
      answerEvidence: observations.answerEvidence,
      sourceType: observations.sourceType,
      sourceId: observations.sourceId,
    })
    .from(observations)
    .where(
      and(
        eq(observations.ownerId, ownerId),
        eq(observations.projectId, projectId),
        inArray(observations.skillId, skillIds),
      ),
    )
    .orderBy(asc(observations.createdAt), asc(observations.id));
}
