import { randomUUID } from 'node:crypto';
import type { ClipResult, ClipTarget } from '../../lib/answer-clips';
import { changeClip, findClip, insertClip, type SavedClip } from '../db/repositories/answer-clips';
import { readInterview } from '../db/repositories/interviews';
import { findMediaAsset, insertMediaAsset } from '../db/repositories/media-assets';
import { matchesAudioHeader } from '../domain/audio-format';
import { getEnv } from '../env';
import { AppError } from '../errors';
import { getAsrAdapter } from '../speech/asr';
import { SpeechSubmissionRejected } from '../speech/transport';
import type { AsrAdapter } from '../speech/types';
import type { FileStorage } from '../storage/file-storage';
import { LocalFileStorage } from '../storage/local-file-storage';
import type { ServiceContext } from './context';

function view(row: SavedClip): ClipResult {
  if (row.status === 'ready')
    return { status: 'ready', assetId: row.assetId, text: row.transcript! };
  // A lost submission acknowledgement cannot safely be submitted a second time.
  const uncertain = row.status === 'submitting' && Date.now() - row.createdAt.getTime() > 180_000;
  return {
    status: row.status === 'failed' || uncertain ? 'failed' : 'pending',
    assetId: row.assetId,
  };
}
function active(row: Awaited<ReturnType<typeof readInterview>>, seq: number) {
  if (!row) throw new AppError('not_found');
  if (row.status !== 'awaiting_answer' || row.state.turns.at(-1)?.seq !== seq)
    throw new AppError('conflict');
}
export async function uploadAnswerClip(
  ctx: ServiceContext,
  t: ClipTarget,
  body: ReadableStream<Uint8Array>,
  expectedBytes?: number,
  storage: FileStorage = new LocalFileStorage(getEnv().STORAGE_DIR),
  asr: AsrAdapter = getAsrAdapter(),
) {
  const existing = await findClip(ctx, t);
  if (existing) return view(existing);
  active(await readInterview(ctx, t.projectId, t.interviewId), t.seq);
  const assetId = randomUUID(),
    storageKey = ctx.ownerId + '/' + t.projectId + '/' + assetId + '.wav';
  const file = await storage.put(storageKey, body, {
    expectedBytes,
    maxBytes: getEnv().MEDIA_MAX_UPLOAD_BYTES,
    inspectPrefix(bytes) {
      if (!matchesAudioHeader('audio/wav', bytes)) throw new AppError('unsupported_type');
    },
  });
  let saved: SavedClip;
  try {
    saved = await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const interview = await readInterview(tx, t.projectId, t.interviewId, true);
      const replay = await findClip(tx, t);
      if (replay) return replay;
      active(interview, t.seq);
      await insertMediaAsset(tx, {
        id: assetId,
        projectId: t.projectId,
        interviewId: t.interviewId,
        kind: 'answer_clip',
        storageKey,
        mimeType: 'audio/wav',
        ...file,
        consentConfirmedAt: new Date(),
      });
      return insertClip(tx, t, assetId, getEnv().SPEECH_PROVIDER);
    });
  } catch (error) {
    if (!(await findMediaAsset(ctx, assetId))) await storage.delete(storageKey);
    throw error;
  }
  if (saved.assetId !== assetId) {
    await storage.delete(storageKey);
    return view(saved);
  }
  const stream = await storage.get(storageKey);
  if (!stream) throw new AppError('media_not_found');
  let id: string;
  try {
    id = await asr.submit(await new Response(stream).blob(), 'answer');
  } catch (error) {
    // Keep the reservation for an ambiguous network failure and never auto-resubmit.
    if (error instanceof SpeechSubmissionRejected)
      return view(await changeClip(ctx, t, 'submitting', { status: 'failed' }));
    throw new AppError('provider_error');
  }
  return view(await changeClip(ctx, t, 'submitting', { status: 'processing', providerTaskId: id }));
}
export async function pollAnswerClip(
  ctx: ServiceContext,
  t: ClipTarget,
  asr: AsrAdapter = getAsrAdapter(),
): Promise<ClipResult> {
  const row = await findClip(ctx, t);
  if (!row) throw new AppError('not_found');
  if (row.status !== 'processing') return view(row);
  if (row.provider !== getEnv().SPEECH_PROVIDER || !row.providerTaskId)
    throw new AppError('provider_error');
  const result = await asr.collect(row.providerTaskId).catch(() => {
    throw new AppError('provider_error');
  });
  if (result.state === 'pending') return view(row);
  const patch =
    result.state === 'done'
      ? {
          status: 'ready' as const,
          transcript: result.utterances.map((u) => u.text).join('\n'),
          rawResult: result.rawResult,
        }
      : { status: 'failed' as const };
  return view(await changeClip(ctx, t, 'processing', patch));
}
