import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { capacityTrace } from '../../lib/interactive-lesson';
import { challengePrompt } from '../agents/tutor/claims';
import { openingReady } from '../agents/tutor/opening';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import type { ModelRequest } from '../ai/types';
import type { AppDatabase } from '../db/client';
import { jobs, llmCalls, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { getEnv } from '../env';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { planCheckpointSchema } from '../pipelines/lesson';
import { createLessonHandler } from './lesson-job';
import { lessonWorkspace } from './lesson-workspace';
import { lessonJobType, readLesson, requestLesson } from './lessons';
import { createProject } from './projects';

databaseTest.beforeEach(({ onTestFinished }) => {
  const env = getEnv();
  const previous = env.LESSON_CLAIM_CHECK;
  env.LESSON_CLAIM_CHECK = 'true';
  onTestFinished(() => {
    env.LESSON_CLAIM_CHECK = previous;
  });
});

async function start(db: AppDatabase) {
  const [owner, other] = await db
    .insert(users)
    .values(
      ['owner', 'other'].map((name) => ({ displayName: name, email: name + '@example.test' })),
    )
    .returning({ ownerId: users.id });
  const ctx = { db, ...owner! };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '练习',
    roleId: 'ai_app',
  });
  const source = { kind: 'skill', skillId: 'ai_app.rag.retrieval' } as const;
  const request = () => requestLesson(ctx, projectId, source);
  const id = await request();
  const run = (fake: FakeLLM) =>
    runNextJob(
      db,
      'verified-lesson',
      registerJobHandlers([
        [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
      ]),
    );
  return {
    id,
    request,
    run,
    workspace: () => lessonWorkspace(ctx, projectId, id),
    outsider: () => lessonWorkspace({ db, ...other! }, projectId, id),
    course: () => readLesson(ctx, projectId, id),
    job: async () => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!,
    calls: () =>
      db
        .select({ purpose: llmCalls.purpose, status: llmCalls.status })
        .from(llmCalls)
        .where(eq(llmCalls.relatedId, id)),
    resume: async (fake: FakeLLM) => {
      await db
        .update(jobs)
        .set({ runAfter: new Date(0) })
        .where(eq(jobs.id, id));
      expect(await request()).toBe(id);
      expect(await run(fake)).toBe(true);
    },
  };
}

databaseTest(
  'only the source is visible when a standalone opening has passed but the full draft is unfinished',
  async ({ db }) => {
    const lesson = await start(db);
    const queued = await lesson.workspace();
    if (queued?.kind !== 'job' || !queued.brief) throw new Error('Expected a staged lesson');
    await lesson.run(new FakeLLM({ 'lesson.generate': [{ fail: true }] }));
    const { state, status, step } = await lesson.job();
    expect({ status, step }).toEqual({ status: 'queued', step: 'generating' });
    const checkpoint = planCheckpointSchema.parse(state);
    expect(checkpoint.opening?.output.steps[0]).toBeDefined();
    expect(checkpoint.openingAudit && openingReady(checkpoint.openingAudit.output)).toBe(true);
    expect(checkpoint.verification?.digest).toBeDefined();
    expect(state.diagnostics).not.toHaveProperty('timing.previewMs');
    const pending = await lesson.workspace();
    expect(pending).toMatchObject({ kind: 'job', brief: queued.brief });
    expect(pending).not.toHaveProperty('preview');
    expect(pending).not.toHaveProperty('course');
    expect(await lesson.course()).toBeNull();
    expect(await lesson.outsider()).toBeNull();
    getEnv().LESSON_CLAIM_CHECK = 'false';
    expect(await lesson.workspace()).not.toHaveProperty('preview');
  },
);

databaseTest(
  'the same interrupted opening is visible in legacy mode until stricter verification is enabled',
  async ({ db }) => {
    getEnv().LESSON_CLAIM_CHECK = 'false';
    const lesson = await start(db);
    await lesson.run(new FakeLLM({ 'lesson.generate': [{ fail: true }] }));
    const { state } = await lesson.job();
    const opening = planCheckpointSchema.parse(state).opening!.output.steps[0]!;
    expect(await lesson.workspace()).toMatchObject({
      kind: 'job',
      preview: { title: opening.title, text: opening.body },
    });
    expect(state.diagnostics).toHaveProperty('timing.previewMs');
    getEnv().LESSON_CLAIM_CHECK = 'true';
    expect(await lesson.workspace()).not.toHaveProperty('preview');
  },
);

databaseTest(
  'resumes the missing challenge only and never bills a second time for an already reviewed lesson',
  async ({ db }) => {
    const lesson = await start(db);
    await lesson.run(new FakeLLM({ 'lesson.challenge': [{ fail: true }] }));
    const paused = await lesson.job();
    expect(paused).toMatchObject({
      status: 'queued',
      step: 'auditing',
      state: { pendingVerification: { whole: expect.any(Object), listening: expect.any(Object) } },
    });
    expect(paused.state).not.toHaveProperty('audit');
    expect(paused.state.diagnostics).not.toHaveProperty('timing.previewMs');
    expect(await lesson.workspace()).not.toHaveProperty('preview');
    expect(await lesson.course()).toBeNull();
    await lesson.resume(
      new FakeLLM({
        'lesson.plan': [],
        'lesson.opening': [],
        'lesson.generate': [],
        'lesson.audit': [],
        'lesson.listen': [],
      }),
    );
    expect(await lesson.job()).toMatchObject({
      status: 'succeeded',
      state: {
        finalAudit: { proof: { problems: [], checks: expect.any(Array) } },
        diagnostics: { counts: { resumes: 1 } },
      },
    });
    const ready = await lesson.workspace();
    expect(ready).toMatchObject({ kind: 'ready', course: { id: lesson.id } });
    expect(ready).not.toHaveProperty('course.content.proof');
    expect(await lesson.outsider()).toBeNull();
    const calls = await lesson.calls();
    for (const purpose of [
      'lesson.plan',
      'lesson.generate',
      'lesson.listen',
      'lesson.challenge',
      'lesson.audit',
    ]) {
      expect(
        calls.filter((row) => row.purpose === purpose && row.status === 'succeeded'),
      ).toHaveLength(1);
    }
    expect(await lesson.request()).toBe(lesson.id);
    expect(await lesson.run(new FakeLLM())).toBe(false);
    expect(await lesson.calls()).toHaveLength(calls.length);
  },
);

databaseTest(
  'withholds the opening while whole review is missing, then delivers the verified interactive diagram',
  async ({ db }) => {
    class Interactive extends FakeLLM {
      override async complete(request: ModelRequest, signal?: AbortSignal) {
        const reply = await super.complete(request, signal);
        if (request.purpose !== 'lesson.plan' || !reply.content) return reply;
        return {
          ...reply,
          content: JSON.stringify({ ...JSON.parse(reply.content), visualExperiment: 'capacity' }),
        };
      }
    }
    const lesson = await start(db);
    await lesson.run(new Interactive({ 'lesson.audit': [{ fail: true }] }));
    const paused = await lesson.job();
    expect(paused).toMatchObject({
      status: 'queued',
      step: 'auditing',
      state: { pendingVerification: { proof: { problems: [] } } },
    });
    expect(paused.state).not.toHaveProperty('audit');
    expect(await lesson.workspace()).not.toHaveProperty('preview');
    expect(await lesson.course()).toBeNull();
    await lesson.resume(
      new FakeLLM({ 'lesson.challenge': [], 'lesson.listen': [], 'lesson.generate': [] }),
    );
    const result = await lesson.workspace();
    if (result?.kind !== 'ready') throw new Error('Expected a reviewed lesson');
    const diagram = result.course.content.steps.find(
      (s) => s.diagram?.kind === 'capacity',
    )?.diagram;
    if (diagram?.kind !== 'capacity') throw new Error('Expected an interactive diagram');
    expect(capacityTrace(diagram, 1)[0]?.waiting).toBe(1);
    expect(capacityTrace(diagram, 2)[0]?.waiting).toBe(0);
  },
);

databaseTest(
  'separates legacy lessons and rejects queued work after a verification prompt changes',
  async ({ db, onTestFinished }) => {
    getEnv().LESSON_CLAIM_CHECK = 'false';
    const legacy = await start(db);
    await legacy.run(new FakeLLM());
    expect(await legacy.course()).toMatchObject({ id: legacy.id });
    expect((await legacy.calls()).map((row) => row.purpose)).not.toContain('lesson.challenge');
    getEnv().LESSON_CLAIM_CHECK = 'true';
    const queued = await legacy.request();
    expect(queued).not.toBe(legacy.id);
    const version = challengePrompt.version;
    onTestFinished(() => {
      challengePrompt.version = version;
    });
    challengePrompt.version = 'next';
    await legacy.run(new FakeLLM());
    const [stale] = await db.select().from(jobs).where(eq(jobs.id, queued));
    expect(stale).toMatchObject({ status: 'failed', lastError: 'lesson_inputs_changed' });
    expect(await db.select().from(llmCalls).where(eq(llmCalls.relatedId, queued))).toHaveLength(0);
    const id = await legacy.request();
    expect([queued, legacy.id]).not.toContain(id);
    expect(await legacy.course()).toMatchObject({ id: legacy.id });
  },
);
