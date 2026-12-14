import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { pcmWav } from '../../lib/answer-recording';
import { sessionProgress } from '../../lib/session-progress';
import type { AppDatabase } from '../db/client';
import { jobs, reviews, transcripts, transcriptRevisions, utterances, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { claimNextJob, saveCheckpoint } from '../jobs/queue';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import type { AsrAdapter } from '../speech/types';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { createProject } from './projects';
import { uploadRecording } from './media';
import { recordingView, retryRecording, transcriptionJobType } from './recordings';
import { createTranscriptionHandler } from './transcription-job';
import { latestReportId, listInterviews } from '../db/repositories/interviews';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { reviewJobType } from './reviews';
import { reviewDetail } from './review-detail';
import { createReviewHandler } from './review-job';
import { confirmCorrection } from './transcript-correction';
import { interviewView } from './interviews';
import { projectNextStep } from './project-next-step';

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

databaseTest('an empty raw recording is kept and does not offer proofreading', async ({ db }) => {
  const { ctx, other, projectId, interviewId, upload, collect, step } = await setup(db);
  collect.mockResolvedValueOnce({ state: 'done', rawResult: { test: true }, utterances: [] });
  await upload();
  await step();

  expect(await recordingView(ctx, projectId, interviewId)).toMatchObject({
    ready: true,
    speech: [],
    job: { status: 'succeeded', step: 'raw_empty' },
  });
  const rows = await listInterviews(ctx, projectId);
  expect(sessionProgress(rows[0]!).state).toBe('transcription_empty');
  expect(projectNextStep(rows, [])).toMatchObject({ state: 'transcription_empty', pending: false });
  expect(await listInterviews(other, projectId)).toEqual([]);
  // Older workers left empty transcriptions awaiting a correction. These should remain recoverable.
  await db
    .update(jobs)
    .set({ status: 'awaiting_user', step: 'raw_ready', claimToken: randomUUID() });
  expect(sessionProgress((await listInterviews(ctx, projectId))[0]!).state).toBe(
    'transcription_empty',
  );
});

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

databaseTest(
  'confirms an owned upload atomically and keeps both completed reports on their original revisions',
  async ({ db }) => {
    const { ctx, other, projectId, interviewId, upload, step } = await setup(db);
    await upload();
    await step();
    const raw = await recordingView(ctx, projectId, interviewId);
    const baseId = raw!.version!.revisionId,
      token = raw!.job.waitToken;
    const first = [
      { from: 1, to: 1, role: 'interviewer', part: 'main', text: '问什么？' },
      { from: 1, to: 1, role: 'candidate', part: 'answer', text: '第一版回答。' },
    ];
    const confirm = (base: string, rows: unknown, wait = token) =>
      confirmCorrection(ctx, projectId, interviewId, base, rows, wait);
    await expect(
      confirmCorrection(other, projectId, interviewId, baseId, first, token),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      confirmCorrection(ctx, randomUUID(), interviewId, baseId, first, token),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(confirm(baseId, first, randomUUID())).rejects.toMatchObject({ code: 'conflict' });
    expect(await db.select().from(transcriptRevisions)).toHaveLength(1);
    const [v2, retry] = await Promise.all([confirm(baseId, first), confirm(baseId, first)]);
    expect(retry).toBe(v2);
    const model = createModelAdapter(new FakeLLM(), 'fake');
    const handlers = registerJobHandlers([
      [reviewJobType, createReviewHandler(model.generateStructured)],
    ]);
    expect(await runNextJob(db, 'reviewer', handlers)).toBe(true);
    const second = [{ ...first[0]! }, { ...first[1]!, from: 2, to: 2, text: '第二版回答。' }];
    await expect(confirm(baseId, second)).rejects.toMatchObject({ code: 'conflict' });
    const v3 = await confirm(v2, second, null);
    expect(await runNextJob(db, 'reviewer', handlers)).toBe(true);
    expect(await confirm(baseId, first)).toBe(v2);
    expect(await runNextJob(db, 'reviewer', handlers)).toBe(false);
    for (const [id, text, number] of [
      [v2, '第一版回答。', 2],
      [v3, '第二版回答。', 3],
    ] as const) {
      const view = await recordingView(ctx, projectId, interviewId, id);
      expect(view?.job.status).toBe('succeeded');
      const detail = await reviewDetail(ctx, projectId, view!.version!.reportId!);
      expect(detail).toMatchObject({
        recordingId: raw!.assetId,
        recordingRevisionId: id,
        revision: number,
        speech: [
          { text: '问什么？' },
          { text, range: { precision: 'chunk', startMs: 300, endMs: 1150 } },
        ],
      });
      expect(view?.version?.rows.map((r) => r.part)).toEqual(['main', 'answer']);
      expect(await recordingView(other, projectId, interviewId, id)).toBeNull();
    }
    // A slow worker may finish an older review after the newest version is already reviewed.
    await db
      .update(reviews)
      .set({ completedAt: new Date('2100-01-01') })
      .where(eq(reviews.revisionId, v2));
    const newest = await recordingView(ctx, projectId, interviewId, v3);
    expect(await latestReportId(ctx, projectId, interviewId)).toBe(newest!.version!.reportId);
    const original = await recordingView(ctx, projectId, interviewId, baseId);
    expect(original?.version).toMatchObject({ raw: true, rows: raw!.speech });
    expect(original?.version?.reportId).toBeUndefined();
    expect(await db.select().from(transcripts)).toMatchObject([{ rawResult: { test: true } }]);
    expect(await recordingView(ctx, projectId, interviewId, randomUUID())).toBeNull();
  },
);
