import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { defaultNarration } from '../../lib/narration';
import { jobs, lessons, lessonStepAnswers, skillObservations, users } from '../db/schema';
import { runLesson } from '../pipelines/lesson';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { databaseTest } from '../db/testing/database-test';
import { createProject } from './projects';
import { lessonWorkspace, saveStepAnswer } from './lesson-workspace';
import { lessonJobType, readLesson, requestLesson, resolveLesson } from './lessons';
import { createNarrator } from './narration';
import { splitSentences } from '../../lib/narration-sentences';
import { createLessonHandler } from './lesson-job';
import { registerJobHandlers, runNextJob } from '../jobs/worker';

databaseTest(
  'publishes only the independently checked opening while the continuation is still writing',
  async ({ db }) => {
    const [owner, visitor] = await db
      .insert(users)
      .values([
        { email: 'opening-owner@example.test', displayName: 'Owner' },
        { email: 'opening-visitor@example.test', displayName: 'Visitor' },
      ])
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '学习',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const lessonId = await requestLesson(ctx, projectId, source);
    const original = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const continuing = Promise.withResolvers<void>();
    const reviewing = Promise.withResolvers<void>();
    const finishWriting = Promise.withResolvers<void>();
    const finishReview = Promise.withResolvers<void>();
    const generate: typeof original = async (request) => {
      if (request.purpose === 'lesson.generate') {
        continuing.resolve();
        await finishWriting.promise;
      }
      if (request.purpose === 'lesson.audit_opening') {
        reviewing.resolve();
        await finishReview.promise;
      }
      return original(request);
    };
    const running = runNextJob(
      db,
      'first-step',
      registerJobHandlers([[lessonJobType, createLessonHandler(generate)]]),
    );
    let preview: { title: string; text: string } | undefined;
    try {
      await Promise.race([Promise.all([continuing.promise, reviewing.promise]), running]);
      expect(await lessonWorkspace(ctx, projectId, lessonId)).not.toHaveProperty('preview');
      finishReview.resolve();
      await vi.waitFor(async () => {
        const page = await lessonWorkspace(ctx, projectId, lessonId);
        expect(page).toMatchObject({ kind: 'job', generation: { step: 'generating' } });
        expect(page).toHaveProperty('preview.title');
        expect(page?.kind === 'job').toBe(true);
        preview = page?.kind === 'job' ? page.preview : undefined;
      });
      expect(await lessonWorkspace({ db, ...visitor! }, projectId, lessonId)).toBeNull();
      expect(await readLesson(ctx, projectId, lessonId)).toBeNull();
    } finally {
      finishWriting.resolve();
      finishReview.resolve();
      await running;
    }
    const course = await readLesson(ctx, projectId, lessonId);
    expect(course?.content.steps[0]).toMatchObject({ title: preview?.title, body: preview?.text });
    expect(course?.content.steps[1]).toBeDefined();
  },
);

databaseTest(
  'restores submitted choices and short answers for the owning learner and narrates saved steps',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['learner', 'visitor'].map((name) => ({
          email: name + '@example.test',
          displayName: name,
        })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! },
      outsider = { db, ...other! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '学习',
      roleId: 'backend',
    });
    const wrongProject = await createProject(ctx, randomUUID(), {
      title: '其他',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const resolved = await resolveLesson(ctx, projectId, source);
    const shared = { body: '观察请求。', narration: '请看开始的请求。', sourcePassageIds: [] };
    const check = {
      kind: 'single_choice',
      prompt: '读到哪个值？',
      options: ['旧值', '新值'],
      answer: '旧值',
      explanation: '读在提交前。',
    } as const;
    const written = {
      kind: 'short_answer',
      prompt: '为什么？',
      answer: '看读取时刻。',
      explanation: '对照提交时刻。',
    } as const;
    const [row] = await db
      .insert(lessons)
      .values({
        ownerId: ctx.ownerId,
        projectId,
        skillId: source.skillId,
        source,
        roleConfigVersion: resolved.roleVersion,
        retrieval: resolved.input.retrieval,
        promptRef: 'lesson.fixture',
        model: 'fake',
        idempotencyKey: randomUUID(),
        content: {
          skillId: source.skillId,
          title: '读取顺序',
          objectives: ['判断旧值'],
          steps: [
            {
              ...shared,
              id: 'step-1',
              title: '选择',
              check: { ...check, options: [...check.options] },
            },
            { ...shared, id: 'step-2', title: '解释', check: written },
            { ...shared, id: 'step-3', title: '回顾' },
          ],
          practice: [written],
          sourcePassageIds: [],
        },
      })
      .returning({ id: lessons.id });
    const target = { projectId, lessonId: row!.id, stepId: 'step-1' };
    expect(await lessonWorkspace(ctx, projectId, row!.id)).toMatchObject({
      kind: 'ready',
      answers: {},
    });
    await expect(saveStepAnswer(ctx, target, '其他选项')).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(
      saveStepAnswer(ctx, { ...target, stepId: 'step-3' }, '文字'),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(saveStepAnswer(outsider, target, '旧值')).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      saveStepAnswer(ctx, { ...target, projectId: wrongProject.id }, '旧值'),
    ).rejects.toMatchObject({ code: 'not_found' });
    const attemptId = randomUUID();
    await saveStepAnswer(ctx, target, '新值', attemptId);
    await saveStepAnswer(ctx, target, '新值', attemptId);
    const hinted = await lessonWorkspace(ctx, projectId, row!.id);
    expect(hinted?.kind === 'ready' && hinted.stepAttempts[target.stepId]).toMatchObject([
      { attemptId, retrySuggested: true },
    ]);
    const secondId = randomUUID();
    await saveStepAnswer(ctx, target, '旧值', secondId, attemptId);
    await expect(
      saveStepAnswer(ctx, { ...target, stepId: 'step-2' }, '另一题', randomUUID(), attemptId),
    ).rejects.toMatchObject({ code: 'validation' });
    const retried = await lessonWorkspace(ctx, projectId, row!.id);
    expect(retried?.kind === 'ready' && retried.stepAttempts[target.stepId]).toMatchObject([
      { attemptId: secondId, retrySuggested: false },
      { attemptId, retrySuggested: true },
    ]);
    const second = { ...target, stepId: 'step-2' };
    await expect(saveStepAnswer(ctx, second, '  ')).rejects.toMatchObject({ code: 'validation' });
    await saveStepAnswer(ctx, second, '  读取先发生。  ');
    expect(await lessonWorkspace(ctx, projectId, row!.id)).toMatchObject({
      kind: 'ready',
      answers: { 'step-1': '旧值', 'step-2': '读取先发生。' },
    });
    expect(await lessonWorkspace(outsider, projectId, row!.id)).toBeNull();
    expect(await db.select().from(lessonStepAnswers)).toHaveLength(2);
    expect(await db.select().from(skillObservations)).toHaveLength(0);

    const speak = vi.fn(async () => Buffer.from('wav'));
    const narrate = createNarrator(speak);
    const request = { kind: 'lesson', ...target } as const;
    await narrate(ctx, request);
    await narrate(ctx, request);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(
      shared.narration,
      expect.objectContaining({ voice: defaultNarration.voice, speed: defaultNarration.speed }),
    );
    await expect(narrate(outsider, request)).rejects.toMatchObject({ code: 'not_found' });
    await expect(narrate(ctx, { ...request, stepId: 'missing' })).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(speak).toHaveBeenCalledTimes(1);
    // One sentence at a time, split the same way as the stage (O1-23).
    const first = splitSentences(shared.narration)[0]!;
    await narrate(ctx, { ...request, sentence: '0' });
    expect(speak).toHaveBeenLastCalledWith(first, expect.anything());
    await expect(narrate(ctx, { ...request, sentence: '40' })).rejects.toMatchObject({
      code: 'not_found',
    });
  },
);

databaseTest(
  'shows the pinned public reading immediately and never returns an unaudited draft',
  async ({ db }) => {
    const [owner, visitor] = await db
      .insert(users)
      .values([
        { email: 'lesson-owner@example.test', displayName: 'Owner' },
        { email: 'lesson-visitor@example.test', displayName: 'Visitor' },
      ])
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const projectId = randomUUID();
    await createProject(ctx, projectId, { title: '学习', roleId: 'backend' });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const lessonId = await requestLesson(ctx, projectId, source);
    expect(await lessonWorkspace(ctx, projectId, lessonId)).toMatchObject({
      kind: 'job',
      status: 'queued',
      brief: {
        title: expect.any(String),
        reference: { url: expect.stringMatching(/^https?:\/\//) },
        text: expect.any(String),
      },
    });
    await db
      .update(jobs)
      .set({ step: 'auditing', state: { initial: { output: { title: '未核验草稿' } } } })
      .where(eq(jobs.id, lessonId));
    const pending = await lessonWorkspace(ctx, projectId, lessonId);
    expect(JSON.stringify(pending)).not.toContain('未核验草稿');
    expect(pending).toMatchObject({ brief: { text: expect.any(String) } });
    expect(pending).not.toHaveProperty('preview');

    const { input } = await resolveLesson(ctx, projectId, source);
    const { initial, audit } = await runLesson(
      input,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(new FakeLLM(), 'fake').generateStructured,
    );
    await db
      .update(jobs)
      .set({ step: 'checking_practice', state: { initial, audit } })
      .where(eq(jobs.id, lessonId));
    expect(await lessonWorkspace(ctx, projectId, lessonId)).toMatchObject({
      kind: 'job',
      preview: { title: initial.output.steps[0]!.title, text: initial.output.steps[0]!.body },
    });
    await db
      .update(jobs)
      .set({ state: { initial, audit, revisions: [{ draft: initial }] } })
      .where(eq(jobs.id, lessonId));
    expect(await lessonWorkspace(ctx, projectId, lessonId)).not.toHaveProperty('preview');
    expect(await lessonWorkspace({ db, ...visitor! }, projectId, lessonId)).toBeNull();
  },
);
