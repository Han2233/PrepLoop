import { randomUUID } from 'node:crypto';
import type { tutorReply } from '../agents/tutor/classroom';
import { expect, vi } from 'vitest';
import { canShowSolution, type ChatEvent } from '../../lib/classroom';
import { lessons, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { deriveSkillProgress } from '../domain/skill-status';
import type { ServiceContext } from './context';
import { askInClass, completeLesson, projectLessons, savePractice } from './classroom';
import { lessonWorkspace } from './lesson-workspace';
import { resolveLesson } from './lessons';
import { createProject } from './projects';

async function classroom(db: ServiceContext['db']) {
  const owners = await db
    .insert(users)
    .values(
      ['learner', 'visitor'].map((name) => ({ displayName: name, email: name + '@example.test' })),
    )
    .returning({ id: users.id });
  const ctx = { db, ownerId: owners[0]!.id };
  const outsider = { db, ownerId: owners[1]!.id };
  const project = { title: '课堂', roleId: 'backend' } as const;
  const { id: projectId } = await createProject(ctx, randomUUID(), project);
  const other = await createProject(ctx, randomUUID(), project);
  const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
  const resolved = await resolveLesson(ctx, projectId, source);
  const retrieval = resolved.input.retrieval;
  const passageId = retrieval.hits[0]!.passageId;
  const step = {
    body: '检查写操作与读取的先后顺序。',
    narration: '观察两个时刻。',
    sourcePassageIds: [passageId],
  };
  const [row] = await db
    .insert(lessons)
    .values({
      ownerId: ctx.ownerId,
      projectId,
      source,
      skillId: source.skillId,
      roleConfigVersion: resolved.roleVersion,
      retrieval,
      promptRef: 'lesson.fixture',
      model: 'fake',
      idempotencyKey: randomUUID(),
      content: {
        skillId: source.skillId,
        title: '读取时刻',
        objectives: ['比较两个时刻'],
        sourcePassageIds: [passageId],
        steps: [
          { ...step, id: 'first', title: '读取' },
          { ...step, id: 'second', title: '写入' },
        ],
        practice: [
          {
            kind: 'single_choice',
            prompt: '提交前读哪一版？',
            options: ['旧版', '新版'],
            answer: '旧版',
            explanation: '新版还未提交。',
          },
          {
            kind: 'short_answer',
            prompt: '根据什么区分两种解释？',
            answer: '记录读取和写入的时刻。',
            explanation: '对照两个有序的记录。',
          },
        ],
      },
    })
    .returning({ lessonId: lessons.id });
  return { ctx, outsider, target: { projectId, ...row! }, other: other.id, passageId };
}

async function collect(stream: ReadableStream<ChatEvent>) {
  const events: ChatEvent[] = [];
  await stream.pipeTo(
    new WritableStream({
      write(event) {
        events.push(event);
      },
    }),
  );
  return events;
}
function chunks(...parts: string[]) {
  return new ReadableStream<string>({
    start(c) {
      for (const part of parts) c.enqueue(part);
      c.close();
    },
  });
}

databaseTest(
  'streams grounded turns, restores context, and persists only complete scoped pairs',
  async ({ db }) => {
    const { ctx, outsider, target, other, passageId } = await classroom(db);
    const first = { turnId: randomUUID(), stepId: 'first', question: '哪个读取先发生？' };
    const reply = vi.fn<typeof tutorReply>(async () => chunks('看记录。', '【资料1】与资料[1]'));
    expect(await collect(await askInClass(ctx, target, first, undefined, reply))).toEqual([
      { kind: 'delta', text: '看记录。' },
      { kind: 'delta', text: '【资料1】与资料[1]' },
      { kind: 'saved', text: '看记录。【资料1】与资料[1]', citedPassageIds: [passageId] },
    ]);
    expect(await collect(await askInClass(ctx, target, first, undefined, reply))).toHaveLength(1);
    expect(reply).toHaveBeenCalledTimes(1);
    await expect(
      askInClass(ctx, target, { ...first, question: '另一题' }, undefined, reply),
    ).rejects.toMatchObject({ code: 'conflict' });
    const next = { ...first, turnId: randomUUID(), stepId: 'second' };
    await collect(await askInClass(ctx, target, next, undefined, reply));
    expect(reply.mock.calls[1]?.[2].map((m) => [m.role, m.stepId])).toEqual([
      ['user', 'first'],
      ['assistant', 'first'],
    ]);
    const third = { ...first, turnId: randomUUID() };
    await expect(
      collect(await askInClass(ctx, target, third, undefined, async () => chunks('资料[1][99]'))),
    ).rejects.toThrow();
    await expect(
      collect(await askInClass(ctx, target, third, undefined, async () => chunks(' '))),
    ).rejects.toThrow();
    const stop = new AbortController();
    const interrupted = await askInClass(ctx, target, third, stop.signal, async () =>
      chunks('半句', '剩余'),
    );
    const reader = interrupted.getReader();
    expect((await reader.read()).value?.kind).toBe('delta');
    stop.abort();
    await expect(reader.read()).rejects.toThrow();
    await expect(askInClass(outsider, target, third)).rejects.toMatchObject({ code: 'not_found' });
    await expect(askInClass(ctx, { ...target, projectId: other }, third)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(askInClass(ctx, target, { ...third, stepId: 'missing' })).rejects.toMatchObject({
      code: 'not_found',
    });
    const view = await lessonWorkspace(ctx, target.projectId, target.lessonId);
    expect(view?.kind === 'ready' && view.chat).toHaveLength(4);
    expect(await projectLessons(ctx, target.projectId)).toMatchObject([
      { questions: 2, attempts: 0 },
    ]);
    expect(await projectLessons(outsider, target.projectId)).toEqual([]);
  },
);

databaseTest(
  'keeps distinct exercise attempts and records explicit course completion once',
  async ({ db }) => {
    const { ctx, outsider, target, other } = await classroom(db);
    const first = { attemptId: randomUUID(), itemIndex: 0, response: '新版' };
    await expect(savePractice(outsider, target, first)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(savePractice(ctx, { ...target, projectId: other }, first)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(savePractice(ctx, target, { ...first, response: '未知' })).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(savePractice(ctx, target, { ...first, itemIndex: 3 })).rejects.toMatchObject({
      code: 'validation',
    });
    const submitted = await Promise.all([
      savePractice(ctx, target, first),
      savePractice(ctx, target, first),
    ]);
    expect(submitted[0]).toEqual(submitted[1]);
    expect(submitted[0]).toMatchObject({
      response: '新版',
      isCorrect: false,
      retrySuggested: true,
    });
    expect(submitted[0]!.feedback).not.toContain('新版还未提交');
    expect(canShowSolution(submitted)).toBe(false);
    await expect(savePractice(ctx, target, { ...first, response: '旧版' })).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(
      await savePractice(ctx, target, {
        ...first,
        attemptId: randomUUID(),
        previousAttemptId: first.attemptId,
        response: '旧版',
      }),
    ).toMatchObject({ isCorrect: true, retrySuggested: false });
    await expect(
      savePractice(ctx, target, {
        attemptId: randomUUID(),
        previousAttemptId: first.attemptId,
        itemIndex: 1,
        response: '另一题',
      }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(
      await savePractice(ctx, target, {
        attemptId: randomUUID(),
        itemIndex: 1,
        response: '要对比时刻。',
      }),
    ).toMatchObject({ isCorrect: null, retrySuggested: true });
    expect(await db.select().from(skillObservations)).toEqual([]);
    await expect(completeLesson(outsider, target)).rejects.toMatchObject({ code: 'not_found' });
    await expect(completeLesson(ctx, { ...target, projectId: other })).rejects.toMatchObject({
      code: 'not_found',
    });
    await Promise.all([completeLesson(ctx, target), completeLesson(ctx, target)]);
    const records = await db.select().from(skillObservations);
    expect(records).toMatchObject([
      { kind: 'lesson_completed', sourceType: 'lesson', sourceId: target.lessonId },
    ]);
    expect(deriveSkillProgress(records).status).toBe('unverified');
    const view = await lessonWorkspace(ctx, target.projectId, target.lessonId);
    expect(view).toMatchObject({ kind: 'ready', completed: true });
    expect(view?.kind === 'ready' && view.attempts).toHaveLength(3);
    expect(await projectLessons(ctx, target.projectId)).toMatchObject([
      { questions: 0, attempts: 3 },
    ]);
    expect(await lessonWorkspace(outsider, target.projectId, target.lessonId)).toBeNull();
  },
);
