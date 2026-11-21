import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { pcmWav } from '../../lib/answer-recording';
import type { AppDatabase } from '../db/client';
import { jobs, transcripts, transcriptRevisions, utterances, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { claimNextJob, saveCheckpoint } from '../jobs/queue';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import type { AsrAdapter } from '../speech/types';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { createProject } from './projects';
import { uploadRecording } from './media';
import { recordingView, retryRecording, transcriptionJobType } from './recordings';
import { createTranscriptionHandler } from './transcription-job';
import { interviewView } from './interviews';

async function setup(db: AppDatabase) {
  const [one, two] = await db
    .insert(users)
    .values(
      ['first', 'other'].map((name) => ({ displayName: name, email: name + '@example.test' })),
    )
    .returning();
  const ctx = { db, ownerId: one!.id },
    other = { db, ownerId: two!.id };
  const projectId = randomUUID(),
    interviewId = randomUUID();
  await createProject(ctx, projectId, { title: '外部录音测试', roleId: 'backend' });
  const storage = new MemoryFileStorage();
  const upload = (owner = ctx, value = 0) =>
    uploadRecording(
      owner,
      {
        projectId,
        interviewId,
        consentConfirmed: true,
        contentType: 'audio/wav',
        contentLength: null,
        body: pcmWav(new Float32Array([value, 1, -1]), 16000).stream(),
      },
      storage,
    );
  const submit = vi.fn<AsrAdapter['submit']>().mockResolvedValue('provider-job');
  const collect = vi.fn<AsrAdapter['collect']>().mockResolvedValue({
    state: 'done',
    rawResult: { test: true },
    utterances: [
      {
        seq: 1,
        speakerLabel: 'A',
        speakerRole: 'unknown',
        text: '合成录音。',
        timingPrecision: 'segment',
        startMs: 300,
        endMs: 1150,
      },
    ],
  });
  const handler = createTranscriptionHandler({ storage, asr: { submit, collect } });
  const handlers = registerJobHandlers([[transcriptionJobType, handler]]);
  const step = () => runNextJob(db, 'replacement-worker', handlers);
  return { ctx, other, projectId, interviewId, upload, submit, collect, handler, step };
}

databaseTest(
  'a replacement worker resumes a submitted task after a lost lease and saves one private raw version',
  async ({ db }) => {
    const { ctx, other, projectId, interviewId, upload, submit, collect, handler, step } =
      await setup(db);
    expect(await upload(other)).toBeNull();
    expect(await upload()).toEqual(await upload());
    await expect(upload(ctx, 0.5)).rejects.toMatchObject({ code: 'conflict' });
    expect(await db.select().from(jobs)).toHaveLength(1);
    expect(await interviewView(ctx, projectId, interviewId)).toBeNull();
    const claim = await claimNextJob(db, 'crashed-worker', [transcriptionJobType]);
    expect(claim).toBeTruthy();
    collect.mockRejectedValueOnce(new Error('Worker stopped before result collection'));
    await expect(
      handler({
        ctx,
        job: claim!,
        signal: new AbortController().signal,
        checkpoint: (progress, tx = db) => saveCheckpoint(tx, claim!, progress),
      }),
    ).rejects.toThrow('Worker stopped');
    expect(await db.select().from(transcripts)).toMatchObject([
      { providerTaskId: 'provider-job', status: 'processing' },
    ]);
    await db
      .update(jobs)
      .set({ heartbeatAt: new Date(0) })
      .where(eq(jobs.id, claim!.id));
    collect.mockResolvedValueOnce({ state: 'pending' });
    await step();
    expect(await db.select().from(jobs)).toMatchObject([
      { status: 'queued', step: 'transcribe', attempts: 0 },
    ]);
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, claim!.id));
    await step();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(collect.mock.calls.every(([id]) => id === 'provider-job')).toBe(true);
    expect(await recordingView(ctx, projectId, interviewId)).toMatchObject({
      ready: true,
      job: { status: 'awaiting_user' },
      speech: [{ speakerLabel: 'A', startMs: 300, endMs: 1150 }],
    });
    expect(await recordingView(other, projectId, interviewId)).toBeNull();
    await expect(retryRecording(other, projectId, interviewId)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await recordingView(ctx, randomUUID(), interviewId)).toBeNull();
    expect(await db.select().from(transcriptRevisions)).toMatchObject([
      { kind: 'raw', confirmedForReviewAt: null },
    ]);
    expect(await db.select().from(utterances)).toMatchObject([
      { speakerRole: 'unknown', timingPrecision: 'segment' },
    ]);
    expect(await step()).toBe(false);
  },
);
databaseTest(
  'an unacknowledged submission cannot be automatically or manually repeated',
  async ({ db }) => {
    const { ctx, projectId, interviewId, upload, submit, collect, step } = await setup(db);
    submit.mockRejectedValueOnce(new Error('Connection lost'));
    await upload();
    await step();
    expect(await recordingView(ctx, projectId, interviewId)).toMatchObject({
      canRetry: false,
      job: { status: 'failed', lastError: 'asr_submission_unknown' },
    });
    await retryRecording(ctx, projectId, interviewId);
    expect(await step()).toBe(false);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(collect).not.toHaveBeenCalled();
  },
);
