import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  correctionRole,
  correctionRows,
  type EditRow,
  type SpeechRow,
} from '../../lib/transcript-correction';
import { retryFailedJob } from '../db/repositories/jobs';
import { recordingScope } from '../db/repositories/recordings';
import {
  interviews,
  jobs,
  qaItems,
  reviews,
  transcriptRevisions,
  transcripts,
  utterances,
} from '../db/schema';
import { compileCorrection } from '../domain/transcript-correction';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { queueReview, reviewJobType } from './reviews';

function versions(ctx: ServiceContext, interviewId: string, transcriptId: string) {
  return ctx.db
    .select({
      id: transcriptRevisions.id,
      number: transcriptRevisions.revisionNo,
      kind: transcriptRevisions.kind,
      parent: transcriptRevisions.basedOnRevisionId,
      hash: transcriptRevisions.editHash,
    })
    .from(transcriptRevisions)
    .where(
      and(
        eq(transcriptRevisions.ownerId, ctx.ownerId),
        eq(transcriptRevisions.interviewId, interviewId),
        eq(transcriptRevisions.transcriptId, transcriptId),
      ),
    )
    .orderBy(desc(transcriptRevisions.revisionNo));
}
function readSpeech(ctx: ServiceContext, interviewId: string, revisionId: string) {
  return ctx.db
    .select()
    .from(utterances)
    .where(
      and(
        eq(utterances.ownerId, ctx.ownerId),
        eq(utterances.interviewId, interviewId),
        eq(utterances.revisionId, revisionId),
      ),
    )
    .orderBy(utterances.seq);
}
async function versionJob(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId: string,
) {
  const [job] = await ctx.db
    .select({ id: jobs.id, status: jobs.status })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, reviewJobType),
        sql`${jobs.payload}->>'projectId' = ${projectId} and ${jobs.payload}->>'interviewId' = ${interviewId} and ${jobs.payload}->>'revisionId' = ${revisionId}`,
      ),
    )
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return job;
}
export async function retryCorrectionReview(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId: string,
) {
  const job = await versionJob(ctx, projectId, interviewId, revisionId);
  if (!job) throw new AppError('not_found');
  await retryFailedJob(ctx, reviewJobType, job.id);
}

/** Called after ownership and recording availability have been checked. */
export async function correctionView(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  transcriptId: string,
  selectedId?: string,
) {
  const history = await versions(ctx, interviewId, transcriptId);
  const selected = selectedId ? history.find((r) => r.id === selectedId) : history[0];
  if (!selected) return null;
  const revisionId = selected.id;
  const [speech, questions, reports, job] = await Promise.all([
    readSpeech(ctx, interviewId, revisionId),
    ctx.db
      .select()
      .from(qaItems)
      .where(
        and(
          eq(qaItems.ownerId, ctx.ownerId),
          eq(qaItems.interviewId, interviewId),
          eq(qaItems.revisionId, revisionId),
        ),
      )
      .orderBy(qaItems.seq),
    ctx.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(
        and(
          eq(reviews.ownerId, ctx.ownerId),
          eq(reviews.projectId, projectId),
          eq(reviews.interviewId, interviewId),
          eq(reviews.revisionId, revisionId),
          eq(reviews.status, 'completed'),
        ),
      )
      .orderBy(desc(reviews.completedAt))
      .limit(1),
    selected.kind === 'raw' ? null : versionJob(ctx, projectId, interviewId, revisionId),
  ]);
  const parts = new Map<string, EditRow['part']>();
  for (const q of questions) {
    q.questionUtteranceIds.forEach((id, i) =>
      parts.set(id, i ? 'question' : q.parentQaItemId ? 'follow_up' : 'main'),
    );
    q.answerUtteranceIds.forEach((id) => parts.set(id, 'answer'));
  }
  const rows: SpeechRow[] = speech.map((u, i) => ({
    from: i + 1,
    to: i + 1,
    role: correctionRole.parse(u.speakerRole),
    part: parts.get(u.id) ?? 'outside',
    text: u.text,
    speakerLabel: u.speakerLabel,
    timingPrecision: u.timingPrecision,
    startMs: u.startMs,
    endMs: u.endMs,
  }));
  return {
    history: history.map(({ id, number, kind }) => ({ id, number, kind })),
    revisionId,
    number: selected.number,
    raw: selected.kind === 'raw',
    latest: revisionId === history[0]!.id,
    rows,
    reportId: reports[0]?.id,
    jobStatus: job?.status,
  };
}

export async function confirmCorrection(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  baseId: string,
  input: unknown,
  waitToken: string | null,
) {
  const parsed = correctionRows.safeParse(input);
  if (!parsed.success) throw new AppError('validation');
  const hash = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex');
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const [recording] = await db
      .select({ id: transcripts.id, state: interviews.state })
      .from(transcripts)
      .innerJoin(
        interviews,
        and(
          eq(interviews.id, interviewId),
          eq(interviews.ownerId, ctx.ownerId),
          eq(interviews.projectId, projectId),
        ),
      )
      .where(and(recordingScope(tx, projectId, interviewId), eq(transcripts.status, 'ready')))
      .for('update', { of: transcripts });
    if (!recording) throw new AppError('not_found');
    const history = await versions(tx, interviewId, recording.id);
    const repeated = history.find((r) => r.parent === baseId && r.hash === hash);
    if (repeated) return repeated.id;
    const current = history[0];
    if (!current || current.id !== baseId) throw new AppError('conflict');
    const { speech, groups } = compileCorrection(
      await readSpeech(tx, interviewId, baseId),
      parsed.data,
    );
    if (current.kind === 'raw') {
      if (!waitToken) throw new AppError('conflict');
      const [closed] = await db
        .update(jobs)
        .set({ status: 'succeeded', step: 'confirmed', claimToken: null })
        .where(
          and(
            eq(jobs.type, 'recording.transcribe'),
            eq(jobs.ownerId, ctx.ownerId),
            eq(jobs.idempotencyKey, ctx.ownerId + '/' + interviewId),
            eq(jobs.status, 'awaiting_user'),
            eq(jobs.claimToken, waitToken),
          ),
        )
        .returning({ id: jobs.id });
      if (!closed) throw new AppError('conflict');
    }
    const revisionId = randomUUID(),
      common = { ownerId: ctx.ownerId, interviewId, revisionId };
    await db.insert(transcriptRevisions).values({
      ownerId: ctx.ownerId,
      interviewId,
      id: revisionId,
      transcriptId: recording.id,
      revisionNo: current.number + 1,
      kind: 'corrected',
      basedOnRevisionId: baseId,
      editHash: hash,
      confirmedForReviewAt: new Date(),
    });
    const lines = speech.map((u) => ({ ...u, ...common, id: randomUUID() }));
    for (let i = 0; i < lines.length; i += 500)
      await db.insert(utterances).values(lines.slice(i, i + 500));
    const ids = groups.map(() => randomUUID());
    const items = groups.map((group, i) => ({
      ...common,
      id: ids[i]!,
      seq: i + 1,
      parentQaItemId: group.parent === null ? null : ids[group.parent],
      followUpIndex: group.followUpIndex,
      skillIds: [],
      questionUtteranceIds: group.question.map((j) => lines[j]!.id),
      answerUtteranceIds: group.answer.map((j) => lines[j]!.id),
    }));
    for (let i = 0; i < items.length; i += 500)
      await db.insert(qaItems).values(items.slice(i, i + 500));
    await queueReview(tx, { projectId, interviewId, revisionId }, recording.state.rubricVersion);
    return revisionId;
  });
}
