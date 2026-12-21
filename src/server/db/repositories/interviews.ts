import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { InterviewState } from '../../domain/interview-state';
import type { ServiceContext } from '../../services/context';
import { emptyRawRecording } from './recordings';
import {
  jobs,
  interviews,
  projects,
  reviews,
  qaItems,
  transcriptRevisions,
  utterances,
} from '../schema';

function scope(ownerId: string, projectId: string, id: string) {
  return and(
    eq(interviews.ownerId, ownerId),
    eq(interviews.projectId, projectId),
    eq(interviews.id, id),
  );
}

export async function readInterview(
  { db, ownerId }: ServiceContext,
  projectId: string,
  id: string,
  lock = false,
) {
  const query = db
    .select()
    .from(interviews)
    .where(and(scope(ownerId, projectId, id), inArray(interviews.source, ['mock', 'retake'])));
  const [row] = await (lock ? query.for('update') : query);
  return row;
}

export function newestReport(
  ctx: ServiceContext,
  projectId: string | typeof interviews.projectId,
  interviewId: string | typeof interviews.id,
) {
  return ctx.db
    .select({ id: reviews.id })
    .from(reviews)
    .innerJoin(
      transcriptRevisions,
      and(
        eq(transcriptRevisions.id, reviews.revisionId),
        eq(transcriptRevisions.interviewId, reviews.interviewId),
        eq(transcriptRevisions.ownerId, ctx.ownerId),
      ),
    )
    .where(
      and(
        eq(reviews.ownerId, ctx.ownerId),
        eq(reviews.projectId, projectId),
        eq(reviews.interviewId, interviewId),
        eq(reviews.status, 'completed'),
      ),
    )
    .orderBy(desc(transcriptRevisions.revisionNo), desc(reviews.completedAt), desc(reviews.id))
    .limit(1);
}

export async function latestReportId(ctx: ServiceContext, projectId: string, interviewId: string) {
  const [row] = await newestReport(ctx, projectId, interviewId);
  return row?.id ?? null;
}

export function listInterviews({ db, ownerId }: ServiceContext, projectId?: string) {
  // Only expose the state of the most recent attempt, never its inputs or errors.
  const latestStatus = (type: 'review.generate' | 'recording.transcribe') => {
    const query = db
      .select({ status: jobs.status })
      .from(jobs)
      .where(
        and(
          eq(jobs.ownerId, ownerId),
          eq(jobs.type, type),
          sql`${jobs.payload}->>'projectId' = ${interviews.projectId}::text`,
          sql`${jobs.payload}->>'interviewId' = ${interviews.id}::text`,
        ),
      )
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(1);
    return sql<typeof jobs.$inferSelect.status | null>`(${query})`;
  };
  return db
    .select({
      id: interviews.id,
      projectId: projects.id,
      projectTitle: projects.title,
      source: interviews.source,
      status: interviews.status,
      startedAt: interviews.startedAt,
      endedAt: interviews.endedAt,
      session: sql<InterviewState['session'] | null>`${interviews.state}->'session'`,
      focus: sql<string | null>`case
        when ${interviews.endedAt} is null then ${interviews.state}->'plan'->coalesce((${interviews.state}->>'mainIndex')::int,0)->>'focus'
        when jsonb_array_length(${interviews.state}->'plan') = 1 then ${interviews.state}#>>'{plan,0,focus}'
        end`,
      earlierRoute: sql<boolean>`coalesce(${interviews.state}->>'roleVersion' <> ${projects.roleConfigVersion}, false)`,
      guidedPractice: sql<boolean>`coalesce(${interviews.state}->>'guidedPractice' = 'true',false)`,
      assistedPractice: sql<boolean>`jsonb_path_exists(${interviews.state}, '$.turns[*] ? (exists (@.hintLevel) && @.answer != null)')`,
      reviewStatus: latestStatus('review.generate'),
      transcriptionStatus: latestStatus('recording.transcribe'),
      emptyTranscription: emptyRawRecording(ownerId, interviews.id),
      reviewId: sql<
        string | null
      >`(${newestReport({ db, ownerId }, interviews.projectId, interviews.id)})`,
    })
    .from(interviews)
    .innerJoin(
      projects,
      and(
        eq(interviews.projectId, projects.id),
        eq(projects.ownerId, ownerId),
        isNull(projects.archivedAt),
      ),
    )
    .where(
      and(
        eq(interviews.ownerId, ownerId),
        projectId ? eq(interviews.projectId, projectId) : undefined,
      ),
    )
    .orderBy(desc(interviews.startedAt), desc(interviews.id));
}

export async function insertInterview(
  { db, ownerId }: ServiceContext,
  data: Pick<typeof interviews.$inferInsert, 'id' | 'projectId' | 'resumeId' | 'jdId' | 'state'>,
  source: 'mock' | 'retake' = 'mock',
) {
  const [row] = await db
    .insert(interviews)
    .values({ ...data, ownerId, source, status: data.state.status })
    .onConflictDoNothing({ target: interviews.id })
    .returning();
  return row;
}

export type SavedInterview = typeof interviews.$inferSelect;
export async function updateState(
  { db, ownerId }: ServiceContext,
  row: SavedInterview,
  state: InterviewState,
  endedAt: Date | null,
) {
  const [updated] = await db
    .update(interviews)
    .set({ state, status: state.status, version: row.version + 1, endedAt })
    .where(and(scope(ownerId, row.projectId, row.id), eq(interviews.version, row.version)))
    .returning();
  return updated;
}

/** Caller holds the winning version update in this transaction. Text has no audio timeline. */
export async function archiveMockTranscript(
  { db, ownerId }: ServiceContext,
  interview: SavedInterview,
) {
  const interviewId = interview.id;
  const revisionId = randomUUID();
  const common = { ownerId, interviewId, revisionId };
  const { turns, plan } = interview.state;
  const hasAnswers = turns.some((turn) => turn.answer !== null && !turn.hintLevel);
  await db.insert(transcriptRevisions).values({
    id: revisionId,
    ownerId,
    interviewId,
    revisionNo: 1,
    kind: interview.source,
    confirmedForReviewAt: hasAnswers ? interview.endedAt : null,
  });
  const speech: (typeof utterances.$inferInsert)[] = [];
  const items: (typeof qaItems.$inferInsert)[] = [];
  const ids = new Map<number, string>();
  for (const turn of turns) {
    const id = randomUUID();
    ids.set(turn.seq, id);
    const questionId = randomUUID();
    speech.push({
      ...common,
      id: questionId,
      seq: speech.length + 1,
      speakerRole: 'interviewer',
      text: turn.question,
      timingPrecision: 'none',
    });
    const answerUtteranceIds: string[] = [];
    if (turn.answer !== null) {
      const answerId = randomUUID();
      speech.push({
        ...common,
        id: answerId,
        seq: speech.length + 1,
        speakerRole: 'candidate',
        text: turn.answer,
        timingPrecision: 'none',
      });
      answerUtteranceIds.push(answerId);
    }
    items.push({
      ...common,
      id,
      seq: turn.seq,
      retakeOfQaItemId: interview.state.retake?.qaItemId,
      retakeOfReviewId: interview.state.retake?.reviewId,
      parentQaItemId: turn.parentSeq === null ? null : ids.get(turn.parentSeq)!,
      followUpIndex: turn.followUpIndex,
      skillIds: plan[turn.mainIndex]!.skillIds,
      questionTemplateId: turn.questionTemplateId,
      questionUtteranceIds: [questionId],
      answerUtteranceIds,
    });
  }
  if (speech.length) await db.insert(utterances).values(speech);
  if (items.length) await db.insert(qaItems).values(items);
  return { revisionId, hasAnswers };
}
