import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { jobs, lessons, llmCalls, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createProject } from './projects';
import { createLessonHandler } from './lesson-job';
import { lessonJobType, readLesson, requestLesson } from './lessons';
import { lessonWorkspace } from './lesson-workspace';
import { enqueueJob } from './jobs';

databaseTest(
  'publishes one owned lesson after a retry and keeps other users and projects isolated',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(['one', 'two'].map((name) => ({ email: name + '@example.test', displayName: name })))
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! },
      outsider = { db, ...other! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'ai_app',
    });
    const source = { kind: 'skill', skillId: 'ai_app.rag.retrieval' } as const;
    await expect(requestLesson(outsider, projectId, source)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      requestLesson(ctx, projectId, { ...source, skillId: 'backend.cache.invalidation' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const [id, duplicate] = await Promise.all([
      requestLesson(ctx, projectId, source),
      requestLesson(ctx, projectId, source),
    ]);
    expect(duplicate).toBe(id);
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      status: 'queued',
      source,
    });
    expect(await lessonWorkspace(outsider, projectId, id)).toBeNull();
    const otherProject = await createProject(ctx, randomUUID(), {
      title: '第二个项目',
      roleId: 'ai_app',
    });
    expect(await lessonWorkspace(ctx, otherProject.id, id)).toBeNull();
    const execute = (fake: FakeLLM) =>
      runNextJob(
        db,
        'lesson-test',
        registerJobHandlers([
          [
            lessonJobType,
            createLessonHandler(createModelAdapter(fake, 'test-model').generateStructured),
          ],
        ]),
      );
    await execute(new FakeLLM({ 'lesson.generate': [{ content: '{}' }, { content: '{}' }] }));
    expect(await readLesson(ctx, projectId, id)).toBeNull();
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      status: 'failed',
    });
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    await execute(new FakeLLM());
    expect(await readLesson(ctx, projectId, id)).toMatchObject({
      id,
      source,
      skillId: source.skillId,
      learningTaskId: null,
      model: 'fake',
    });
    expect(await readLesson(outsider, projectId, id)).toBeNull();
    expect(await readLesson(ctx, randomUUID(), id)).toBeNull();
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    expect(await execute(new FakeLLM())).toBe(false);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(job).toMatchObject({ status: 'succeeded', state: { lessonId: id } });
    await enqueueJob(outsider, {
      type: lessonJobType,
      idempotencyKey: randomUUID(),
      payload: job!.payload,
    });
    await execute(new FakeLLM());
    expect(await db.select().from(lessons)).toHaveLength(1);
    expect(
      await db.select().from(llmCalls).where(eq(llmCalls.ownerId, outsider.ownerId)),
    ).toHaveLength(0);
  },
);
