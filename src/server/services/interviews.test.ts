import { interviewClosingView, saveInterviewClosing } from './interview-closing';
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
import { prepareInterviewPractice } from './interview-practice';
import { readProject } from '../db/repositories/projects';
import { getMediaDownload } from './media';
import { pollAnswerClip, uploadAnswerClip } from './answer-clips';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import type { AppDatabase } from '../db/client';
import { readInterview } from '../db/repositories/interviews';
import {
  jobs,
  llmCalls,
  personalMaterialItems,
  personalMaterials,
  qaItems,
  skillObservations,
  transcriptRevisions,
  users,
  utterances,
} from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createInterviewHandler } from './interview-job';
import {
  finishInterview,
  interviewAreas,
  interviewJobType,
  interviewView,
  listInterviews,
  recommendInterviewPractice,
  retryInterview,
  revealInterviewHint,
  skipInterviewQuestion,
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
import { requestLesson } from './lessons';
import { projectSkillMap } from './skill-map';
import { addMaterialTopic } from './personal-materials';
import { saveProjectDocument } from './project-documents';

databaseTest(
  'a recommendation follows saved practice and starts an isolated one-question session',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    const first = await recommendInterviewPractice(ctx, project);
    expect(first?.reason).toContain('还没练到');
    expect(await recommendInterviewPractice(other, project)).toBeNull();
    await expect(
      startInterview(ctx, project, id, { skillId: 'backend.unknown.missing' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await startInterview(ctx, project, id, { skillId: first!.skillId });
    expect((await readInterview(ctx, project, id))?.state).toMatchObject({
      plan: [{ focus: first!.title, skillIds: [first!.skillId] }],
      maxFollowUps: 0,
    });
    await step();
    await submitInterviewAnswer(ctx, project, id, 1, '我会核对这个场景给出的条件。');
    expect(await view()).toMatchObject({ ended: true, status: 'completed' });
    const next = await recommendInterviewPractice(ctx, project);
    expect(next?.skillId).not.toBe(first!.skillId);
    const retryId = randomUUID();
    await startInterview(ctx, project, retryId, { skillId: first!.skillId });
    expect((await readInterview(ctx, project, retryId))?.state.plan[0]?.practice).toMatchObject({
      approach: 'different_judgment',
      recentQuestions: [(await view())!.turns[0]!.question],
    });
  },
);

databaseTest(
  'trying a gap once lets another topic rotate in without marking the gap fixed',
  async ({ db }) => {
    const { ctx, project, id, step } = await setup(db);
    const { skillId } = (await recommendInterviewPractice(ctx, project))!;
    await db.insert(skillObservations).values({
      ownerId: ctx.ownerId,
      projectId: project,
      skillId,
      kind: 'finding',
      sourceType: 'finding',
      sourceId: randomUUID(),
      summary: '请再解释判断依据。',
      issueType: 'knowledge_gap',
      verdict: 'keep',
      answerEvidence: {
        utteranceId: randomUUID(),
        revisionId: randomUUID(),
        charStart: 0,
        charEnd: 2,
        quote: '不知',
      },
    });
    expect((await recommendInterviewPractice(ctx, project))?.reason).toContain('复盘');
    await startInterview(ctx, project, id, { skillId });
    await step();
    await submitInterviewAnswer(ctx, project, id, 1, '我会先检查这个条件。');
    expect((await recommendInterviewPractice(ctx, project))?.skillId).not.toBe(skillId);
    expect((await projectSkillMap(ctx, project, skillId))?.selected?.status).toBe('gap_found');
  },
);

databaseTest(
  'a chosen material must belong to the project and remains outside the scoring criteria',
  async ({ db }) => {
    const { ctx, other, project, id, step } = await setup(db);
    const focus = '下单工具超时后怎样判断能否重试？';
    const [material] = await db
      .insert(personalMaterials)
      .values({
        ownerId: ctx.ownerId,
        title: focus,
        body: focus + '这里是原作者的回答。',
        digest: 'test-source',
        readyAt: new Date(0),
      })
      .returning();
    const [entry] = await db
      .insert(personalMaterialItems)
      .values({
        ownerId: ctx.ownerId,
        materialId: material!.id,
        focus,
        family: '重试',
        keywords: [],
        quote: focus,
        kind: 'question',
        offset: 0,
      })
      .returning();
    const skillId = 'backend.personal.t' + entry!.id.replaceAll('-', '');
    await expect(startInterview(ctx, project, id, { skillId })).rejects.toMatchObject({
      code: 'not_found',
    });
    await addMaterialTopic(ctx, project, entry!.id);
    await expect(startInterview(other, project, randomUUID(), { skillId })).rejects.toMatchObject({
      code: 'project_not_found',
    });
    await startInterview(ctx, project, id, { skillId });
    expect((await readInterview(ctx, project, id))?.state.plan).toMatchObject([
      { focus, skillIds: [], practice: { personalSkillId: skillId } },
    ]);
    expect(await step()).toBe(true);
    expect((await readInterview(ctx, project, id))?.state.turns[0]?.question).toContain(focus);
    expect((await projectSkillMap(ctx, project, skillId))?.selected?.active).toBe(true);
    await db
      .update(personalMaterials)
      .set({ enabled: false })
      .where(eq(personalMaterials.id, material!.id));
    expect((await projectSkillMap(ctx, project, skillId))?.selected?.active).toBe(false);
    await expect(requestLesson(ctx, project, { kind: 'skill', skillId })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(startInterview(ctx, project, randomUUID(), { skillId })).rejects.toMatchObject({
      code: 'not_found',
    });
  },
);

databaseTest(
  'submitting and finishing saves that answer once and starts review without a new interview step',
  async ({ db }) => {
    const { ctx, project, id, step, view } = await setup(db);
    await startInterview(ctx, project, id);
    await step();
    const answer = '我先确认请求是仍在处理，还是已经失败。';
    await submitInterviewAnswer(ctx, project, id, 1, answer, undefined, true);
    await submitInterviewAnswer(ctx, project, id, 1, answer, undefined, true);
    expect(await view()).toMatchObject({
      ended: true,
      turns: [{ answer }],
      reviewJob: { status: 'queued' },
    });
    expect(await step()).toBe(false);
    expect(await db.select().from(transcriptRevisions)).toHaveLength(1);
    expect(await db.select().from(jobs).where(eq(jobs.type, 'review.generate'))).toHaveLength(1);
  },
);

databaseTest(
  'skipping is owner-scoped, idempotent and leaves no answer evidence',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    await startInterview(ctx, project, id);
    await step();
    await expect(skipInterviewQuestion(other, project, id, 1)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(revealInterviewHint(ctx, project, id, 1, 1)).rejects.toMatchObject({
      code: 'conflict',
    });
    await skipInterviewQuestion(ctx, project, id, 1);
    await skipInterviewQuestion(ctx, project, id, 1);
    await step();
    await submitInterviewAnswer(ctx, project, id, 2, '我会验证重复请求的处理。', undefined, true);
    expect(await view()).toMatchObject({
      ended: true,
      turns: [{ answer: null, skipped: true }, { answer: '我会验证重复请求的处理。' }],
      reviewJob: { status: 'queued' },
    });
    const items = await db.select().from(qaItems).orderBy(qaItems.seq);
    expect(items.map((item) => item.answerUtteranceIds.length)).toEqual([0, 1]);
  },
);

databaseTest(
  'assisted practice survives reload and still generates review normally after viewing hints',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    await startInterview(ctx, project, id, { quick: true });
    await step();
    await expect(revealInterviewHint(other, project, id, 1, 1)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(skipInterviewQuestion(ctx, project, id, 1)).rejects.toMatchObject({
      code: 'conflict',
    });
    await revealInterviewHint(ctx, project, id, 1, 1);
    await revealInterviewHint(ctx, project, id, 1, 2);
    await revealInterviewHint(ctx, project, id, 1, 1);
    expect(await view()).toMatchObject({
      turns: [{ hintLevel: 2 }],
      practiceGuide: { focus: expect.any(String) },
    });
    const answer = '我会验证提交以后查询到的订单结果。';
    await submitInterviewAnswer(ctx, project, id, 1, answer);
    expect(await view()).toMatchObject({
      ended: true,
      assistedPractice: true,
      turns: [{ answer }],
      reviewJob: { status: 'queued' },
    });
    expect(await listInterviews(ctx, project)).toMatchObject([{ assistedPractice: true }]);
    const savedProject = await readProject(ctx, project);
    expect((await prepareInterviewPractice(ctx, savedProject!)).record.size).toBe(0);
    expect(await db.select().from(transcriptRevisions)).toMatchObject([
      { confirmedForReviewAt: expect.any(Date) },
    ]);
    expect(await db.select().from(jobs).where(eq(jobs.type, reviewJobType))).toHaveLength(1);
    expect(await db.select().from(skillObservations)).toEqual([]);
  },
);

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

databaseTest(
  'a scoped HR session is visible in history without crediting professional skills',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    const areas = await interviewAreas(ctx, project);
    await expect(interviewAreas(other, project)).rejects.toMatchObject({
      code: 'project_not_found',
    });
    const session = { round: 'hr' as const, minutes: 15 as const, areaId: areas[0]!.areaId };
    await expect(
      startInterview(ctx, project, id, { session: { ...session, areaId: 'foreign' } }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await startInterview(ctx, project, id, { session });
    expect((await view())?.session).toEqual(session);
    expect((await listInterviews(ctx, project))[0]?.session).toEqual(session);
    await step();
    expect((await view())?.turns[0]?.question).toContain('吸引');
    await submitInterviewAnswer(
      ctx,
      project,
      id,
      1,
      '我更希望每天能接触这些工作。',
      undefined,
      true,
    );
    const { record } = await prepareInterviewPractice(ctx, (await readProject(ctx, project))!);
    expect([...record.values()].some((entry) => entry.sessions)).toBe(false);
  },
);

databaseTest(
  'long professional and manager sessions schedule their own question budgets',
  async ({ db }) => {
    const { ctx, project, id } = await setup(db);
    await startInterview(ctx, project, id, { session: { round: 'professional', minutes: 30 } });
    const professional = (await readInterview(ctx, project, id))!.state;
    expect(professional.plannedMainCount).toBe(6);
    expect(professional.plan).toHaveLength(8);
    expect(new Set(professional.plan.flatMap((t) => t.skillIds)).size).toBe(8);

    const managerId = randomUUID();
    await startInterview(ctx, project, managerId, { session: { round: 'manager', minutes: 30 } });
    const manager = (await readInterview(ctx, project, managerId))!.state;
    expect(manager.plan).toHaveLength(6);
    expect(manager.plannedMainCount).toBeUndefined();
  },
);

databaseTest(
  'optional closing uses the saved JD and leaves archived assessment untouched',
  async ({ db }) => {
    const { ctx, other, project, id, step, view } = await setup(db);
    const quote = '每月参与一次轮值';
    await saveProjectDocument(ctx, project, 'job_description', randomUUID(), {
      mode: 'text',
      text: quote + '。',
    });
    await saveInterviewSettings(ctx, { mainQuestionCount: 2, maxFollowUps: 0 });
    await startInterview(ctx, project, id, { session: { round: 'hr' } });
    expect(await interviewClosingView(ctx, project, id)).toBeNull();
    for (let seq = 1; seq <= 2; seq++) {
      await step();
      await submitInterviewAnswer(ctx, project, id, seq, '我会先确认需求，再协调同事。');
      await step();
    }
    const closed = await view();
    expect(closed).toMatchObject({ status: 'completed', ended: true });
    expect(closed?.reviewJob).toBeDefined();
    await saveProjectDocument(ctx, project, 'job_description', randomUUID(), {
      mode: 'text',
      text: '新版本，每周参与一次轮值。',
    });
    const input = {
      projectId: project,
      interviewId: id,
      question: '这个岗位多久轮一次班？',
    };
    expect(await saveInterviewClosing(other, input)).toBe(false);
    expect(await interviewClosingView(other, project, id)).toBeNull();
    const before = await db.select().from(utterances);
    const fake = new FakeLLM({
      'interview.closing': [
        {
          content: JSON.stringify({
            quoteIndex: 0,
            reply: '岗位描述里写明每月参与一次轮值，具体排班会提前一周同步。',
            simulated: false,
            coaching: '资深信号点评：确认值班节奏很务实，可进一步了解告警响应 SLA。',
            suggestion: null,
          }),
        },
        {
          content: JSON.stringify({
            quoteIndex: null,
            reply: '【模拟团队回复】入职前两周通常由导师带教熟悉核心链路，再逐步独立负责模块。',
            simulated: true,
            coaching: '资深信号点评：关注入职上手节奏不错，可进一步锚定首季业务目标。',
            suggestion: null,
          }),
        },
      ],
    });
    const complete = vi.spyOn(fake, 'complete');
    const generate = createModelAdapter(fake, 'fake').generateStructured;
    const concurrent = await Promise.all([
      saveInterviewClosing(ctx, input, generate),
      saveInterviewClosing(ctx, input, generate),
    ]);
    expect(concurrent).toContain(true);
    expect(complete).toHaveBeenCalledTimes(1);
    // Asking a second closing question is allowed; a third is capped at 2.
    expect(
      await saveInterviewClosing(ctx, { ...input, question: '新人入职前两周怎么安排？' }, generate),
    ).toBe(true);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(
      await saveInterviewClosing(ctx, { ...input, question: '第三个问题会被忽略吗？' }, generate),
    ).toBe(true);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(await saveInterviewClosing(ctx, { ...input, question: null })).toBe(true);
    expect(await interviewClosingView(ctx, project, id)).toMatchObject({
      remainingQuestions: 0,
      exchange: {
        kind: 'answered',
        question: '新人入职前两周怎么安排？',
        simulated: true,
        turns: [
          { question: input.question, jdQuote: quote, simulated: false },
          { question: '新人入职前两周怎么安排？', simulated: true },
        ],
      },
    });
    expect(await db.select().from(utterances)).toEqual(before);
    expect((await view())?.reviewJob?.id).toBe(closed?.reviewJob?.id);
  },
);

databaseTest('skipping the closing exchange survives page refresh', async ({ db }) => {
  const { ctx, project, id, step, view } = await setup(db);
  await saveInterviewSettings(ctx, { mainQuestionCount: 2, maxFollowUps: 0 });
  await startInterview(ctx, project, id, { session: { round: 'hr' } });
  for (let seq = 1; seq <= 2; seq++) {
    await step();
    await submitInterviewAnswer(ctx, project, id, seq, '我先了解工作中每个人负责哪一部分。');
    await step();
  }
  const reviewId = (await view())?.reviewJob?.id;
  expect(reviewId).toBeDefined();
  const input = { projectId: project, interviewId: id, question: null };
  expect(await saveInterviewClosing(ctx, input)).toBe(true);
  expect(await saveInterviewClosing(ctx, { ...input, question: '团队怎么分工？' })).toBe(true);
  expect(await interviewClosingView(ctx, project, id)).toEqual({
    exchange: { kind: 'skipped' },
    remainingQuestions: 0,
  });
  expect((await view())?.reviewJob?.id).toBe(reviewId);
});

databaseTest(
  'supports project_deep_dive with maxFollowUps=5, pressure persona, and line-numbered scratchpad submission',
  async ({ db }) => {
    const { ctx, project, id, step, view } = await setup(db);
    await startInterview(ctx, project, id, {
      session: { round: 'project_deep_dive', minutes: 15, pressure: 'grilling' },
    });
    const saved = await readInterview(ctx, project, id);
    expect(saved?.state.maxFollowUps).toBe(5);
    expect(saved?.state.pressure).toBe('grilling');
    expect(saved?.state.session).toEqual({
      round: 'project_deep_dive',
      minutes: 15,
      pressure: 'grilling',
    });
    await step();
    await submitInterviewAnswer(ctx, project, id, 1, '我主导了幂等改造。', undefined, false, {
      mode: 'code_sql',
      content: 'CREATE UNIQUE INDEX uk_req ON orders(req_id);\nINSERT IGNORE INTO orders ...',
    });
    const updated = await view();
    expect(updated?.turns[0]?.answer).toBe(
      '我主导了幂等改造。\n\n[工作台草稿 · 代码 / SQL]\n1: CREATE UNIQUE INDEX uk_req ON orders(req_id);\n2: INSERT IGNORE INTO orders ...',
    );
  },
);
