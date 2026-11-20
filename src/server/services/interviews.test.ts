import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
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
import { getInterviewSettings, saveInterviewSettings } from './account';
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
