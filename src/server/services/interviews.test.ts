import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { pcmWav } from '../../lib/answer-recording';
import { answerClips } from '../db/schema';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { getAsrAdapter } from '../speech/asr';
import { SpeechSubmissionRejected } from '../speech/transport';
import { createReviewHandler } from './review-job';
import { reviewJobType } from './reviews';
import { reviewDetail } from './review-detail';
import { getMediaDownload } from './media';
import { pollAnswerClip, uploadAnswerClip } from './answer-clips';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import type { AppDatabase } from '../db/client';
import { readInterview } from '../db/repositories/interviews';
import { jobs, llmCalls, qaItems, transcriptRevisions, users, utterances } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createInterviewHandler } from './interview-job';
import {
  finishInterview,
  interviewJobType,
  interviewView,
  listInterviews,
  retryInterview,
  startInterview,
  submitInterviewAnswer,
} from './interviews';
import { defaultNarration } from '../../lib/narration';
import { createNarrator } from './narration';
import {
  getInterviewSettings,
  saveInterviewSettings,
  getNarrationSettings,
  saveNarrationSettings,
} from './account';
import { createProject } from './projects';
import { saveProjectDocument } from './project-documents';

async function setup(db: AppDatabase) {
  const [a, b] = await db
    .insert(users)
    .values(
      ['first', 'second'].map((displayName) => ({
        displayName,
        email: displayName + '@example.test',
      })),
    )
    .returning();
  const ctx = { db, ownerId: a!.id },
    other = { db, ownerId: b!.id };
  const { id: project } = await createProject(ctx, randomUUID(), {
    title: '文字面试测试',
    roleId: 'backend',
  });
  const id = randomUUID();
  const handlers = registerJobHandlers([
    [
      interviewJobType,
      createInterviewHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
    ],
  ]);
  const step = () => runNextJob(db, 'test-worker', handlers);
  const view = () => interviewView(ctx, project, id);
  return { ctx, other, project, id, step, view };
}

databaseTest(
  'resumes the same session, binds follow-ups, archives once and isolates owners and projects',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    const resume = randomUUID();
    await saveProjectDocument(ctx, project, 'resume', resume, {
      mode: 'text',
      text: '合成的面试资料。',
    });
    await startInterview(ctx, project, id);
    await startInterview(ctx, project, id);
    await saveProjectDocument(ctx, project, 'resume', randomUUID(), {
      mode: 'text',
      text: '新版本。',
    });
    expect((await readInterview(ctx, project, id))?.resumeId).toBe(resume);
    expect(await step()).toBe(true);
    expect(await step()).toBe(false);
    const first = await view();
    expect(first).toMatchObject({ status: 'awaiting_answer', turns: [{ seq: 1, answer: null }] });
    expect(await view()).toEqual(first);
    const text = '我会按请求标识记录。';
    await submitInterviewAnswer(ctx, project, id, 1, text);
    await submitInterviewAnswer(ctx, project, id, 1, text);
    await expect(submitInterviewAnswer(ctx, project, id, 1, '其他文字')).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(await view()).toMatchObject({ status: 'deciding', turns: [{ answer: text }] });
    await step();
    await step();
    const follow = await view();
    expect(follow?.turns[1]).toMatchObject({
      seq: 2,
      mainIndex: 0,
      followUpIndex: 1,
      answer: null,
    });
    expect(follow?.turns[1]?.question).toContain(text);
    expect(follow?.turns[0]).not.toHaveProperty('decision');
    expect(await view()).toEqual(follow);
    const anotherProject = (
      await createProject(ctx, randomUUID(), { title: '另一项目', roleId: 'backend' })
    ).id;
    expect(await interviewView(ctx, anotherProject, id)).toBeNull();
    expect(await interviewView(other, project, id)).toBeNull();
    expect(await listInterviews(other)).toEqual([]);
    await expect(submitInterviewAnswer(other, project, id, 2, text)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(finishInterview(ctx, anotherProject, id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(startInterview(other, project, randomUUID())).rejects.toMatchObject({
      code: 'project_not_found',
    });
    const second = randomUUID();
    await startInterview(ctx, project, second);
    expect((await listInterviews(ctx, project)).map((row) => row.id).sort()).toEqual(
      [id, second].sort(),
    );
    await finishInterview(ctx, project, id);
    await finishInterview(ctx, project, id);
    const [revision] = await db.select().from(transcriptRevisions);
    expect(revision).toMatchObject({
      ownerId: ctx.ownerId,
      interviewId: id,
      kind: 'mock',
      revisionNo: 1,
    });
    const speech = await db.select().from(utterances).orderBy(utterances.seq);
    expect(speech.map((u) => u.speakerRole)).toEqual(['interviewer', 'candidate', 'interviewer']);
    expect(
      speech.every((u) => u.timingPrecision === 'none' && u.startMs === null && u.endMs === null),
    ).toBe(true);
    expect(speech[1]?.text).toBe(text);
    const [main, child] = await db.select().from(qaItems).orderBy(qaItems.seq);
    expect(main).toMatchObject({
      revisionId: revision!.id,
      parentQaItemId: null,
      questionUtteranceIds: [speech[0]!.id],
      answerUtteranceIds: [speech[1]!.id],
    });
    expect(child).toMatchObject({
      revisionId: revision!.id,
      parentQaItemId: main!.id,
      answerUtteranceIds: [],
    });
    await finishInterview(ctx, project, second);
    await step();
    expect((await interviewView(ctx, project, second))?.turns).toEqual([]);
    expect(await db.select().from(jobs).where(eq(jobs.type, 'review.generate'))).toMatchObject([
      { status: 'queued', payload: { revisionId: revision!.id, interviewId: id } },
    ]);
  },
);

databaseTest(
  'can retry a failed question without losing the plan, then finish naturally',
  async ({ db }) => {
    const { ctx, project, id, step, view } = await setup(db);
    await startInterview(ctx, project, id);
    await db.update(jobs).set({ maxAttempts: 1 }).where(eq(jobs.type, interviewJobType));
    const broken = createModelAdapter(
      new FakeLLM({ 'interview.question': [{ fail: true }] }),
      'fake',
    );
    await runNextJob(
      db,
      'broken',
      registerJobHandlers([[interviewJobType, createInterviewHandler(broken.generateStructured)]]),
    );
    const failed = await view();
    expect(failed).toMatchObject({ failed: true, turns: [] });
    await retryInterview(ctx, project, id, failed!.version);
    for (let i = 0; i < 25; i++) {
      const current = await view();
      if (current!.ended) break;
      if (current!.status === 'awaiting_answer') {
        const seq = current!.turns.at(-1)!.seq;
        await submitInterviewAnswer(ctx, project, id, seq, '这是合成回答 ' + seq);
      } else expect(await step()).toBe(true);
    }
    expect(await view()).toMatchObject({ status: 'completed', ended: true });
    expect(await db.select().from(transcriptRevisions)).toHaveLength(1);
    expect(await db.select().from(jobs).where(eq(jobs.type, 'review.generate'))).toHaveLength(1);
  },
);

databaseTest(
  'a late model result cannot reopen a session ended during generation',
  async ({ db }) => {
    const { ctx, project, id, view } = await setup(db);
    await startInterview(ctx, project, id);
    const model = createModelAdapter(new FakeLLM(), 'fake');
    const handler = createInterviewHandler(async (input) => {
      await finishInterview(ctx, project, id);
      return model.generateStructured(input);
    });
    await runNextJob(db, 'late-worker', registerJobHandlers([[interviewJobType, handler]]));
    expect(await view()).toMatchObject({ ended: true, status: 'abandoned', turns: [] });
    expect(await db.select().from(transcriptRevisions)).toHaveLength(1);
    expect(await db.select().from(utterances)).toHaveLength(0);
    expect(await db.select().from(jobs).where(eq(jobs.type, 'review.generate'))).toHaveLength(0);
  },
);

databaseTest(
  'snapshots owner settings when starting and skips the decision call when follow-ups are off',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    expect(await getInterviewSettings(ctx)).toEqual({ mainQuestionCount: 3, maxFollowUps: 2 });
    await saveInterviewSettings(ctx, { mainQuestionCount: 1, maxFollowUps: 0 });
    await startInterview(ctx, project, id);
    await saveInterviewSettings(ctx, { mainQuestionCount: 10, maxFollowUps: 5 });
    expect(await getInterviewSettings(other)).toEqual({ mainQuestionCount: 3, maxFollowUps: 2 });
    await startInterview(ctx, project, id);
    await step();
    await submitInterviewAnswer(ctx, project, id, 1, '我会在同一事务内提交。');
    await step();
    expect(await view()).toMatchObject({ ended: true, status: 'completed', turns: [{ seq: 1 }] });
    expect(
      await db.select().from(llmCalls).where(eq(llmCalls.purpose, 'interview.follow_up')),
    ).toHaveLength(0);
    const next = randomUUID();
    await startInterview(ctx, project, next);
    const saved = await readInterview(ctx, project, next);
    expect(saved?.state.plan).toHaveLength(10);
    expect(saved?.state.maxFollowUps).toBe(5);
  },
);

databaseTest(
  'resumes one transcription and archives only the selected recording and corrected answer',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    await saveInterviewSettings(ctx, { mainQuestionCount: 1, maxFollowUps: 0 });
    await startInterview(ctx, project, id);
    await step();
    const target = { projectId: project, interviewId: id, seq: 1, clipId: randomUUID() };
    const wav = pcmWav(new Float32Array([0, 1, -1]), 16000);
    const storage = new MemoryFileStorage();
    const offline = getAsrAdapter();
    const asr = { submit: vi.fn(offline.submit), collect: vi.fn(offline.collect) };
    const upload = () => uploadAnswerClip(ctx, target, wav.stream(), wav.size, storage, asr);
    const result = await upload();
    expect(result.status).toBe('pending');
    expect(await upload()).toEqual(result);
    expect(asr.submit).toHaveBeenCalledTimes(1);
    await expect(
      submitInterviewAnswer(ctx, project, id, 1, '草稿', target.clipId),
    ).rejects.toMatchObject({ code: 'conflict' });
    for (const wrong of [
      { ...target, seq: 2 },
      { ...target, interviewId: randomUUID() },
    ]) {
      await expect(pollAnswerClip(ctx, wrong, asr)).rejects.toMatchObject({ code: 'not_found' });
    }
    await expect(pollAnswerClip(other, target, asr)).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      uploadAnswerClip(other, target, wav.stream(), wav.size, storage, asr),
    ).rejects.toMatchObject({ code: 'not_found' });
    asr.collect.mockRejectedValueOnce(new Error('Temporary error'));
    await expect(pollAnswerClip(ctx, target, asr)).rejects.toMatchObject({
      code: 'provider_error',
    });
    asr.collect.mockResolvedValueOnce({ state: 'pending' });
    expect(await pollAnswerClip(ctx, target, asr)).toEqual(result);
    const ready = await pollAnswerClip(ctx, target, asr);
    expect(ready.status).toBe('ready');
    expect(await pollAnswerClip(ctx, target, asr)).toEqual(ready);
    expect(asr.submit).toHaveBeenCalledTimes(1);
    const replacement = { ...target, clipId: randomUUID() };
    const chosen = await uploadAnswerClip(ctx, replacement, wav.stream(), wav.size, storage, asr);
    await pollAnswerClip(ctx, replacement, asr);
    const answer = '我会先去核对请求编号。';
    await submitInterviewAnswer(ctx, project, id, 1, answer, replacement.clipId);
    await submitInterviewAnswer(ctx, project, id, 1, answer, replacement.clipId);
    await expect(
      submitInterviewAnswer(ctx, project, id, 1, answer, target.clipId),
    ).rejects.toMatchObject({ code: 'conflict' });
    await step();
    expect(await view()).toMatchObject({
      ended: true,
      turns: [{ answer, answerAudioId: chosen.assetId }],
    });
    const [saved] = await db
      .select()
      .from(answerClips)
      .where(eq(answerClips.assetId, chosen.assetId));
    expect(saved).toMatchObject({
      transcript: '这是用于离线开发的模拟转写。',
      rawResult: { fake: true },
      status: 'ready',
    });
    expect(
      await db.select().from(utterances).where(eq(utterances.speakerRole, 'candidate')),
    ).toMatchObject([{ text: answer, timingPrecision: 'none' }]);
    expect(await getMediaDownload(other, chosen.assetId, storage)).toBeNull();
    const review = createReviewHandler(
      createModelAdapter(new FakeLLM(), 'fake').generateStructured,
    );
    await runNextJob(db, 'review', registerJobHandlers([[reviewJobType, review]]));
    const report = await reviewDetail(ctx, project, (await view())!.reviewId!);
    expect(report?.speech.filter((row) => row.audioId)).toMatchObject([
      { role: 'candidate', text: answer, audioId: chosen.assetId },
    ]);
    const clip = await getMediaDownload(ctx, chosen.assetId, storage);
    expect(await new Response(await clip!.read({ start: 0, end: 3 })).text()).toBe('RIFF');
  },
);

databaseTest(
  'terminal and ambiguous submission failures can never resubmit the same clip',
  async ({ db }) => {
    const { ctx, project, id, step } = await setup(db);
    await startInterview(ctx, project, id);
    await step();
    const wav = pcmWav(new Float32Array([0, 1]), 16000);
    const storage = new MemoryFileStorage();
    const submit = vi.fn(getAsrAdapter().submit);
    const asr = { submit, collect: vi.fn(getAsrAdapter().collect) };
    const target = { projectId: project, interviewId: id, seq: 1, clipId: randomUUID() };
    const upload = (clipId: string) =>
      uploadAnswerClip(ctx, { ...target, clipId }, wav.stream(), wav.size, storage, asr);
    submit.mockRejectedValueOnce(new SpeechSubmissionRejected('Unsupported'));
    expect((await upload(target.clipId)).status).toBe('failed');
    expect((await upload(target.clipId)).status).toBe('failed');
    const unknown = randomUUID();
    submit.mockRejectedValueOnce(new Error('Lost response'));
    await expect(upload(unknown)).rejects.toMatchObject({ code: 'provider_error' });
    expect((await upload(unknown)).status).toBe('pending');
    await db
      .update(answerClips)
      .set({ createdAt: new Date(Date.now() - 200_000) })
      .where(eq(answerClips.id, unknown));
    expect((await pollAnswerClip(ctx, { ...target, clipId: unknown }, asr)).status).toBe('failed');
    expect(submit).toHaveBeenCalledTimes(2);
    expect(asr.collect).not.toHaveBeenCalled();
  },
);

databaseTest(
  'remembers narration per account, independently of question counts, and reads only the current owned turn',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    const settings = { voice: 'xunanchuan_v3.1', speed: 'slow', autoRead: true } as const;
    await saveNarrationSettings(ctx, settings);
    await saveInterviewSettings(ctx, { mainQuestionCount: 2, maxFollowUps: 1 });
    expect(await getNarrationSettings(ctx)).toEqual(settings);
    expect(await getNarrationSettings(other)).toEqual(defaultNarration);
    await saveNarrationSettings(ctx, settings);
    expect(await getInterviewSettings(ctx)).toEqual({ mainQuestionCount: 2, maxFollowUps: 1 });
    await startInterview(ctx, project, id);
    await step();
    const speak = vi.fn(async () => Buffer.from('sample'));
    const narrate = createNarrator(speak);
    const first = { kind: 'question', projectId: project, interviewId: id, seq: '1' } as const;
    const main = (await view())!.turns[0]!;
    await Promise.all([narrate(ctx, first), narrate(ctx, first)]);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(main.question, settings);
    for (const [owner, target] of [
      [other, first],
      [ctx, { ...first, projectId: randomUUID() }],
      [ctx, { ...first, seq: '2' }],
    ] as const) {
      await expect(narrate(owner, target)).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(speak).toHaveBeenCalledTimes(1);
    await submitInterviewAnswer(ctx, project, id, 1, '我会按请求标识记录。');
    await step();
    await step();
    const follow = (await view())!.turns[1]!;
    expect(follow.followUpIndex).toBe(1);
    await expect(narrate(ctx, first)).rejects.toMatchObject({ code: 'not_found' });
    await narrate(ctx, { ...first, seq: '2' });
    expect(speak).toHaveBeenLastCalledWith(follow.question, settings);
  },
);
