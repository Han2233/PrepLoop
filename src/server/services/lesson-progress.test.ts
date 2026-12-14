import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { jobs, lessonProgress, lessons, projects, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import type { ServiceContext } from './context';
import {
  completeLesson,
  continueBySkill,
  latestUnfinishedLesson,
  learningSpaceLessons,
  lessonGenerationList,
  projectLessons,
} from './classroom';
import { recordLessonProgress } from './lesson-progress';
import { resolveLesson } from './lessons';
import { createProject } from './projects';

const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;

async function lessonFor(ctx: ServiceContext, projectId: string, title: string) {
  const resolved = await resolveLesson(ctx, projectId, source);
  const passageId = resolved.input.retrieval.hits[0]!.passageId;
  const step = { body: '对照两次读取。', narration: '先看读取。', sourcePassageIds: [passageId] };
  const [row] = await ctx.db
    .insert(lessons)
    .values({
      ownerId: ctx.ownerId,
      projectId,
      source,
      skillId: source.skillId,
      roleConfigVersion: resolved.roleVersion,
      retrieval: resolved.input.retrieval,
      promptRef: 'lesson.fixture',
      model: 'fake',
      idempotencyKey: randomUUID(),
      content: {
        skillId: source.skillId,
        title,
        objectives: ['比较两次读取'],
        sourcePassageIds: [passageId],
        steps: ['first', 'second', 'third'].map((id) => ({ ...step, id, title: id })),
        practice: [],
      },
    })
    .returning({ lessonId: lessons.id });
  return { projectId, lessonId: row!.lessonId };
}

async function accounts(db: ServiceContext['db']) {
  const rows = await db
    .insert(users)
    .values(['learner', 'visitor'].map((n) => ({ displayName: n, email: n + '@example.test' })))
    .returning({ id: users.id });
  const learner = { db, ownerId: rows[0]!.id };
  const visitor = { db, ownerId: rows[1]!.id };
  const project = { title: '课堂', roleId: 'backend' } as const;
  const mine = await createProject(learner, randomUUID(), project);
  const theirs = await createProject(visitor, randomUUID(), project);
  return { learner, visitor, mine: mine.id, theirs: theirs.id };
}

databaseTest(
  'keeps one overwritable position per lesson and reports it as a step count',
  async ({ db }) => {
    const { learner, mine } = await accounts(db);
    const older = await lessonFor(learner, mine, '旧课');
    const course = await lessonFor(learner, mine, '新课');
    await recordLessonProgress(learner, course, 'second');
    expect(
      (await projectLessons(learner, mine)).find((c) => c.id === course.lessonId),
    ).toMatchObject({
      position: { stepId: 'second', step: 2, total: 3, finished: false },
    });
    // Going back overwrites the position; it is where the learner is, not how far they got.
    await recordLessonProgress(learner, course, 'first');
    // Positions read back at millisecond precision; keep the two saves apart.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await recordLessonProgress(learner, older, 'practice');
    const listed = await projectLessons(learner, mine);
    expect(listed.find((c) => c.id === course.lessonId)?.position).toMatchObject({ step: 1 });
    expect(listed.find((c) => c.id === older.lessonId)?.position).toMatchObject({
      step: 3,
      total: 3,
      finished: true,
    });
    expect(await db.$count(lessonProgress)).toBe(2);
    // "Continue" opens the lesson of this skill the learner read last.
    expect(continueBySkill(listed).get(source.skillId)?.lessonId).toBe(older.lessonId);
    // Reading position is not learning evidence.
    expect(await db.$count(skillObservations)).toBe(0);
  },
);

databaseTest('accepts only steps of the lesson and keeps accounts apart', async ({ db }) => {
  const { learner, visitor, mine, theirs } = await accounts(db);
  const course = await lessonFor(learner, mine, '我的课');
  const other = await lessonFor(visitor, theirs, '别人的课');
  await expect(recordLessonProgress(learner, course, 'fourth')).rejects.toMatchObject({
    code: 'validation',
  });
  // Another account's lesson does not exist for this learner, whichever project id is given.
  await expect(recordLessonProgress(learner, other, 'first')).rejects.toMatchObject({
    code: 'not_found',
  });
  await expect(
    recordLessonProgress(learner, { projectId: mine, lessonId: other.lessonId }, 'first'),
  ).rejects.toMatchObject({ code: 'not_found' });
  await expect(recordLessonProgress(visitor, course, 'first')).rejects.toMatchObject({
    code: 'not_found',
  });
  await recordLessonProgress(learner, course, 'third');
  await recordLessonProgress(visitor, other, 'first');
  expect((await projectLessons(learner, mine)).map((c) => c.position?.stepId)).toEqual(['third']);
  expect((await projectLessons(visitor, theirs)).map((c) => c.position?.stepId)).toEqual(['first']);
  expect(await projectLessons(visitor, mine)).toEqual([]);
});

databaseTest(
  'shows completed courses separately, even after reopening an earlier step',
  async ({ db }) => {
    const { learner, mine, visitor, theirs } = await accounts(db);
    const completed = await lessonFor(learner, mine, '已完成的课');
    const reading = await lessonFor(learner, mine, '正在学的课');
    const unopened = await lessonFor(learner, mine, '待开始的课');
    const other = await lessonFor(visitor, theirs, '别人的课');

    await recordLessonProgress(learner, reading, 'practice');
    await completeLesson(learner, completed);
    // A later reread changes the saved position, not whether the learner finished the course.
    await recordLessonProgress(learner, completed, 'first');
    await recordLessonProgress(visitor, other, 'third');

    const { inProgress, finished, ready } = await learningSpaceLessons(learner);
    expect(inProgress).toMatchObject([
      { id: reading.lessonId, position: { stepId: 'practice' }, completedAt: null },
    ]);
    expect(finished).toMatchObject([
      { id: completed.lessonId, position: { stepId: 'first' }, completedAt: expect.any(Date) },
    ]);
    expect(ready).toMatchObject([{ id: unopened.lessonId }]);
    expect(latestUnfinishedLesson(await projectLessons(learner, mine))?.lessonId).toBe(
      reading.lessonId,
    );

    await completeLesson(learner, reading);
    expect(latestUnfinishedLesson(await projectLessons(learner, mine))).toBeUndefined();
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, mine));
    expect(await learningSpaceLessons(learner)).toEqual({
      inProgress: [],
      finished: [],
      ready: [],
    });
  },
);

databaseTest(
  'opens a completed lesson at its first step if no position was saved',
  async ({ db }) => {
    const { learner, mine } = await accounts(db);
    const completed = await lessonFor(learner, mine, '已完成的课');

    await completeLesson(learner, completed);

    const courses = await projectLessons(learner, mine);
    expect(courses).toMatchObject([
      { id: completed.lessonId, position: null, progressAt: null, completedAt: expect.any(Date) },
    ]);
    expect(continueBySkill(courses).get(source.skillId)).toMatchObject({
      lessonId: completed.lessonId,
      completedAt: expect.any(Date),
      position: { stepId: 'first', step: 1, total: 3, finished: false },
    });
    expect(latestUnfinishedLesson(courses)).toBeUndefined();
    expect(await db.$count(lessonProgress)).toBe(0);
    expect(await db.$count(skillObservations)).toBe(1);
  },
);

databaseTest(
  'only lists the current lesson generation for a source in an active, owned project',
  async ({ db }) => {
    const { learner, mine, visitor, theirs } = await accounts(db);
    const add = async (
      target: ServiceContext,
      projectId: string,
      status: 'queued' | 'failed' | 'succeeded',
      createdAt: Date,
    ) =>
      (
        await db
          .insert(jobs)
          .values({
            ownerId: target.ownerId,
            type: 'lesson.generate',
            payload: { projectId, source },
            status,
            idempotencyKey: randomUUID(),
            createdAt,
          })
          .returning({ id: jobs.id })
      )[0];
    await add(learner, mine, 'failed', new Date('2020-01-01'));
    const waiting = await add(learner, mine, 'queued', new Date('2020-01-02'));
    await add(visitor, theirs, 'failed', new Date('2020-01-03'));
    expect(await lessonGenerationList(learner)).toMatchObject([
      { id: waiting?.id, status: 'queued', source, projectId: mine },
    ]);
    expect(await lessonGenerationList(learner, theirs)).toEqual([]);
    await add(learner, mine, 'succeeded', new Date('2020-01-04'));
    expect(await lessonGenerationList(learner, mine)).toEqual([]);
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, theirs));
    expect(await lessonGenerationList(visitor, theirs)).toEqual([]);
  },
);
