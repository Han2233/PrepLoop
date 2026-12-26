import { randomUUID } from 'node:crypto';
import type { tutorReply } from '../agents/tutor/classroom';
import { expect, vi } from 'vitest';
import { canShowSolution, type ChatEvent } from '../../lib/classroom';
import { lessons, skillObservations, users, deepseekKeys } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { deriveSkillProgress } from '../domain/skill-status';
import type { ServiceContext } from './context';
import { readLesson } from './lessons';
import { writeLessonPracticePreference } from '../db/repositories/users';
import { readLessonPractice, setLessonChoice, prepareVariant } from './lesson-practice';
import {
  askInClass,
  completeLesson,
  projectLessons,
  savePractice,
  saveLinkedPractice,
} from './classroom';
import { lessonWorkspace } from './lesson-workspace';
import { resolveLesson } from './lessons';
import { createProject } from './projects';

async function classroom(db: ServiceContext['db'], recall = false) {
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
        ...(recall && {
          target: {
            exercise: '两次读取之间更新了记录，怎样确认读到的是哪一版？',
            criteria: ['比较两个时刻。', '找出版本证据。'],
          },
        }),
        practice: recall
          ? []
          : [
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

databaseTest(
  'keeps recall separate from completion, explicit choices scoped to one lesson and submissions owner-bound',
  async ({ db }) => {
    const { ctx, outsider, target, other } = await classroom(db, true);
    const course = (await readLesson(ctx, target.projectId, target.lessonId))!;
    const state = () => readLessonPractice(ctx, course);
    const { digest, intent } = await state();
    expect(intent.source).toBe('unspecified');
    await writeLessonPracticePreference(ctx, true);
    expect((await state()).intent).toEqual({ source: 'account', enabled: true });
    await setLessonChoice(ctx, target, false);
    expect((await state()).intent).toEqual({ source: 'lesson', enabled: false });
    await setLessonChoice(ctx, target, null);
    expect((await state()).intent).toEqual({ source: 'account', enabled: true });
    await writeLessonPracticePreference(ctx, false);
    expect((await state()).intent).toEqual({ source: 'account', enabled: false });
    await expect(setLessonChoice(outsider, target, true)).rejects.toMatchObject({
      code: 'not_found',
    });
    const link = { ...target, digest };
    const answer = { itemIndex: 0, attemptId: randomUUID(), response: '我先看两次读取的时间。' };
    await expect(saveLinkedPractice(outsider, link, 'recall', answer)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      saveLinkedPractice(ctx, { ...link, projectId: other }, 'recall', answer),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      saveLinkedPractice(ctx, { ...link, digest: '0'.repeat(64) }, 'recall', answer),
    ).rejects.toMatchObject({ code: 'conflict' });
    const result = await saveLinkedPractice(ctx, link, 'recall', answer);
    expect(result).toEqual(await saveLinkedPractice(ctx, link, 'recall', answer));
    expect(result).toMatchObject({ itemIndex: -1, isCorrect: null, retrySuggested: false });
    expect(result.feedback).toContain('找出版本证据');
    await expect(
      saveLinkedPractice(ctx, link, 'recall', { ...answer, response: '改写' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(saveLinkedPractice(ctx, link, 'variant', answer)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await projectLessons(ctx, target.projectId)).toMatchObject([
      { attempts: 1, completedAt: null },
    ]);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
  },
);

databaseTest(
  'rejects unsafe variants, retries only the exercise, shares no lease and preserves old lesson content',
  async ({ db }) => {
    const { ctx, outsider, target } = await classroom(db, true);
    const course = (await readLesson(ctx, target.projectId, target.lessonId))!;
    const state = () => readLessonPractice(ctx, course);
    const link = { ...target, digest: (await state()).digest };
    const item = {
      kind: 'single_choice' as const,
      prompt: '版本相同，能否仅据此推断两次读取时刻相同？',
      options: ['能', '不能'],
      answer: '不能',
      explanation: '一次写入后可以有不同时间的多次读取。',
    };
    const calls = Array.from({ length: 4 }, () => ({
      invocationId: randomUUID(),
      promptRef: 'fixture',
      requestedModel: 'test',
      responseModel: 'test',
    }));
    const safe = vi.fn(async () => ({ item, calls }));
    await expect(prepareVariant(outsider, link, safe)).rejects.toMatchObject({ code: 'not_found' });
    await expect(prepareVariant(ctx, link, safe)).rejects.toMatchObject({
      code: 'deepseek_key_required',
    });
    await db
      .insert(deepseekKeys)
      .values({ ownerId: ctx.ownerId, suffix: 'test', encryptedKey: 'fixture' });
    await expect(
      prepareVariant(ctx, link, async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(await state()).toMatchObject({ reason: 'interrupted', pending: false, item: undefined });
    await prepareVariant(ctx, link, async () => ({ reason: 'ambiguous' }) as const);
    expect(await state()).toMatchObject({ reason: 'ambiguous', pending: false, item: undefined });
    const joint = await Promise.allSettled([
      prepareVariant(ctx, link, safe),
      prepareVariant(ctx, link, safe),
    ]);
    expect(joint.some((x) => x.status === 'fulfilled')).toBe(true);
    await prepareVariant(ctx, link, safe);
    expect(safe).toHaveBeenCalledOnce();
    expect(await state()).toMatchObject({ item, reason: undefined, pending: false });
    await setLessonChoice(ctx, target, false);
    expect((await state()).item).toEqual(item);
    const response = { itemIndex: 0, attemptId: randomUUID(), response: '不能' };
    const attempt = await saveLinkedPractice(ctx, link, 'variant', response);
    expect(attempt).toMatchObject({ itemIndex: -2, isCorrect: true, feedback: item.explanation });
    await expect(saveLinkedPractice(ctx, link, 'recall', response)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect((await readLesson(ctx, target.projectId, target.lessonId))?.content).toEqual(
      course.content,
    );
    expect(await db.select().from(skillObservations)).toHaveLength(0);
  },
);
