import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { jobs, lessons, llmCalls, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { v2LessonContentSchema } from '../pipelines/lesson/v2-pipeline';
import { createLessonHandler, createV2LessonHandler } from './lesson-job';
import { v2LessonLeaseMs } from './lesson-timing';
import { lessonJobType, requestLesson } from './lessons';
import { createProject } from './projects';

databaseTest(
  'persists v2 interactive lesson metadata in existing JSONB column with 2 LLM calls and owner isolation',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['v2-one', 'v2-two'].map((name) => ({ email: name + '@example.test', displayName: name })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const outsider = { db, ...other! };

    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '后端冲刺',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    await expect(requestLesson(outsider, projectId, source)).rejects.toMatchObject({
      code: 'not_found',
    });

    const jobId = await requestLesson(ctx, projectId, source);
    const llm = new FakeLLM();
    const adapter = createModelAdapter(llm, 'fake');
    const ran = await runNextJob(
      db,
      'v2-worker',
      registerJobHandlers([
        [
          lessonJobType,
          createLessonHandler(adapter.generateStructured, {
            pipeline: 'v2',
            format: 'interactive',
          }),
        ],
      ]),
    );
    expect(ran).toBe(true);

    const [row] = await db.select().from(lessons).where(eq(lessons.id, jobId));
    expect(row).toBeDefined();
    expect(row!.ownerId).toBe(ctx.ownerId);
    const content = v2LessonContentSchema.parse(row!.content);
    expect(content.v2).toMatchObject({
      version: 2,
      format: 'interactive',
    });
    expect(content.steps[0]?.diagram?.kind).toBe('interleaving');

    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, jobId));
    expect(calls.map((c) => c.purpose)).toEqual(['lesson.compose', 'lesson.sanity']);

    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    expect(job).toMatchObject({
      status: 'succeeded',
      step: 'saved',
      state: {
        lessonId: jobId,
        pipeline: 'v2',
        format: 'interactive',
        roleArchetype: 'engineering',
        sanityOutcome: 'pass',
      },
    });
  },
);

databaseTest(
  'runs 1-call drill_card kill-switch and enforces 90s v2 lease timeout',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'v2-drill@example.test', displayName: 'Drill' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: 'AI 应用冲刺',
      roleId: 'ai_app',
    });

    const source = { kind: 'skill', skillId: 'ai_app.rag.retrieval' } as const;
    const jobId = await requestLesson(ctx, projectId, source);
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    await runNextJob(
      db,
      'v2-drill-worker',
      registerJobHandlers([
        [
          lessonJobType,
          createV2LessonHandler(adapter.generateStructured, { format: 'drill_card' }),
        ],
      ]),
    );

    const [row] = await db.select().from(lessons).where(eq(lessons.id, jobId));
    const content = v2LessonContentSchema.parse(row!.content);
    expect(content.v2.format).toBe('drill_card');
    expect(content.steps).toHaveLength(1);
    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, jobId));
    expect(calls.map((c) => c.purpose)).toEqual(['lesson.compose']);

    // Verify 90s v2LessonLeaseMs timeout stops a stalled compose call cleanly.
    const secondSource = { kind: 'skill', skillId: 'ai_app.rag.chunking' } as const;
    const stalledJobId = await requestLesson(ctx, projectId, secondSource);
    const budget = new AbortController();
    const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
    const clock = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) => (ms === v2LessonLeaseMs ? budget.signal : nativeTimeout(ms)));
    const waiting = Promise.withResolvers<void>();
    const unblock = Promise.withResolvers<void>();
    try {
      const stalledHandler = createV2LessonHandler(async (request) => {
        waiting.resolve();
        await unblock.promise;
        request.signal?.throwIfAborted();
        return adapter.generateStructured(request);
      });
      const running = runNextJob(
        db,
        'v2-timeout-worker',
        registerJobHandlers([[lessonJobType, stalledHandler]]),
      );
      await Promise.race([waiting.promise, running]);
      budget.abort();
      await running;
      const [failed] = await db.select().from(jobs).where(eq(jobs.id, stalledJobId));
      expect(failed).toMatchObject({ status: 'failed', lastError: 'lesson_timeout' });
    } finally {
      unblock.resolve();
      clock.mockRestore();
    }
  },
);
