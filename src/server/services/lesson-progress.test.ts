import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { lessonProgress, lessons, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import type { ServiceContext } from './context';
import { continueBySkill, projectLessons } from './classroom';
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
