import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  emptyRawRecording,
  findRecording,
  recordingScope,
  saveRawTranscript,
} from '../db/repositories/recordings';
import { transcripts } from '../db/schema';
import { getEnv } from '../env';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { getAsrAdapter } from '../speech/asr';
import { SpeechSubmissionRejected } from '../speech/transport';
import type { AsrAdapter } from '../speech/types';
import type { FileStorage } from '../storage/file-storage';
import { LocalFileStorage } from '../storage/local-file-storage';
import { withNormalizedRecording } from '../storage/normalize-recording';

const payload = z.strictObject({ projectId: z.uuid(), interviewId: z.uuid() });
const awaiting = { status: 'awaiting_user', step: 'raw_ready', state: {} } as const;
const empty = { status: 'succeeded', step: 'raw_empty', state: {} } as const;
export function createTranscriptionHandler(
  options: { storage?: FileStorage; asr?: AsrAdapter } = {},
): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const parsed = payload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('invalid_job_payload', false);
    const { projectId, interviewId } = parsed.data;
    const row = await findRecording(ctx, projectId, interviewId);
    if (!row) throw new JobFailure('recording_missing', false);
    const scope = recordingScope(ctx, projectId, interviewId);
    if (row.status === 'ready') {
      const [result] = await ctx.db
        .select({ empty: emptyRawRecording(ctx.ownerId, interviewId) })
        .from(transcripts)
        .where(scope);
      return result?.empty ? empty : awaiting;
    }
    if (row.provider !== getEnv().SPEECH_PROVIDER)
      throw new JobFailure('speech_config_changed', false);
    // The provider has no idempotency key. A crash across the submit boundary requires reconciliation.
    if (row.status === 'submitting') throw new JobFailure('asr_submission_unknown', false);
    const asr = options.asr ?? getAsrAdapter();
    let taskId = row.providerTaskId;
    if (!taskId) {
      const store = options.storage ?? new LocalFileStorage(getEnv().STORAGE_DIR);
      await checkpoint({ step: 'normalize', state: {} });
      const stream = await store.get(row.storageKey);
      if (!stream) throw new JobFailure('recording_missing', false);
      taskId = await withNormalizedRecording(stream, row.mimeType, signal, async (wav) => {
        await ctx.db.transaction(async (db) => {
          await checkpoint({ step: 'submit', state: {} }, db);
          const reserved = await db
            .update(transcripts)
            .set({ status: 'submitting' })
            .where(and(scope, eq(transcripts.status, 'queued')))
            .returning({ id: transcripts.id });
          if (!reserved.length) throw new JobFailure('asr_submission_unknown', false);
        });
        let id: string;
        try {
          id = await asr.submit(wav, 'recording');
        } catch (error) {
          if (error instanceof SpeechSubmissionRejected) {
            await ctx.db
              .update(transcripts)
              .set({ status: 'queued' })
              .where(and(scope, eq(transcripts.status, 'submitting')));
            throw new JobFailure('asr_rejected', false);
          }
          throw new JobFailure('asr_submission_unknown', false);
        }
        // Keep a delayed acknowledgement even if this worker has just lost its lease.
        await ctx.db
          .update(transcripts)
          .set({ status: 'processing', providerTaskId: id })
          .where(and(scope, eq(transcripts.status, 'submitting')));
        return id;
      });
    }
    const polls = z.int().nonnegative().safeParse(job.state.polls).data ?? 0;
    await checkpoint({ step: 'transcribe', state: { polls } });
    const result = await asr.collect(taskId);
    if (result.state === 'pending')
      return {
        status: 'queued',
        step: 'transcribe',
        state: { polls: polls + 1 },
        delaySeconds: Math.min(30, 2 ** Math.min(polls + 1, 5)),
      };
    if (result.state === 'failed') throw new JobFailure('asr_failed', false);
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: 'raw_ready', state: {} }, db);
      await saveRawTranscript({ ...ctx, db }, projectId, interviewId, result);
    });
    return result.utterances.length === 0 ? empty : awaiting;
  };
}
