import { and, eq } from 'drizzle-orm';
import type { AsrTask } from '../../speech/types';
import type { ServiceContext } from '../../services/context';
import { interviews, mediaAssets, transcripts, transcriptRevisions, utterances } from '../schema';

export function recordingScope(ctx: ServiceContext, projectId: string, interviewId: string) {
  return and(
    eq(transcripts.ownerId, ctx.ownerId),
    eq(transcripts.projectId, projectId),
    eq(transcripts.interviewId, interviewId),
  );
}

export async function findRecording(ctx: ServiceContext, projectId: string, interviewId: string) {
  const [row] = await ctx.db
    .select({
      id: transcripts.id,
      mediaAssetId: transcripts.mediaAssetId,
      provider: transcripts.provider,
      providerTaskId: transcripts.providerTaskId,
      status: transcripts.status,
      mimeType: mediaAssets.mimeType,
      sizeBytes: mediaAssets.sizeBytes,
      sha256: mediaAssets.sha256,
      storageKey: mediaAssets.storageKey,
    })
    .from(transcripts)
    .innerJoin(
      mediaAssets,
      and(
        eq(mediaAssets.id, transcripts.mediaAssetId),
        eq(mediaAssets.ownerId, ctx.ownerId),
        eq(mediaAssets.projectId, projectId),
        eq(mediaAssets.interviewId, interviewId),
        eq(mediaAssets.kind, 'recording'),
      ),
    )
    .where(recordingScope(ctx, projectId, interviewId));
  return row;
}

export async function saveRawTranscript(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  result: Extract<AsrTask, { state: 'done' }>,
) {
  const [saved] = await ctx.db
    .update(transcripts)
    .set({ status: 'ready', rawResult: result.rawResult })
    .where(and(recordingScope(ctx, projectId, interviewId), eq(transcripts.status, 'processing')))
    .returning({ id: transcripts.id });
  if (!saved) return;
  const [revision] = await ctx.db
    .insert(transcriptRevisions)
    .values({
      ownerId: ctx.ownerId,
      interviewId,
      transcriptId: saved.id,
      kind: 'raw',
      revisionNo: 1,
    })
    .returning({ id: transcriptRevisions.id });
  for (let i = 0; i < result.utterances.length; i += 500) {
    const rows = result.utterances
      .slice(i, i + 500)
      .map((u) => ({ ...u, ownerId: ctx.ownerId, interviewId, revisionId: revision!.id }));
    await ctx.db.insert(utterances).values(rows);
  }
}

export async function insertUploadedInterview(
  ctx: ServiceContext,
  input: Pick<typeof interviews.$inferInsert, 'id' | 'projectId' | 'resumeId' | 'jdId' | 'state'>,
) {
  const [inserted] = await ctx.db
    .insert(interviews)
    .values({
      ...input,
      ownerId: ctx.ownerId,
      source: 'upload',
      status: 'completed',
      endedAt: new Date(),
    })
    .onConflictDoNothing({ target: interviews.id })
    .returning({ id: interviews.id });
  return Boolean(inserted);
}
