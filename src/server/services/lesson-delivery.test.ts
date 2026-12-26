import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getEnv } from '../env';
import { projects, llmCalls } from '../db/schema';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { jobs, users } from '../db/schema';
import { loadRoleConfig } from '../content/load-role-config';
import { createProject } from './projects';
import { cancelJob } from './jobs';
import { lessonWorkspace } from './lesson-workspace';
import {
  requestLesson,
  lessonPreparation,
  preparationStatus,
  cancelLessonPreparation,
} from './lessons';
import { createLessonHandler } from './lesson-job';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { publicCards } from '../domain/public-bank';
import {
  publicCourseSpec,
  exactFoundation,
  verifyEdition,
  editionHash,
  editionPath,
  buildPublicEdition,
} from './public-lessons';

databaseTest(
  'only one selected course can run ahead and the foreground joins it without paying twice',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['ahead', 'other'].map((name) => ({ email: name + '@example.test', displayName: name })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! },
      outsider = { db, ...other! };
    const { id } = await createProject(ctx, randomUUID(), { title: '准备', roleId: 'backend' });
    const role = await loadRoleConfig('backend');
    const [a, b] = role.skills
      .flatMap((g) => g.topics)
      .filter((t) => !t.deprecated)
      .map((t) => ({ kind: 'skill' as const, skillId: t.skillId }));
    const first = await requestLesson(ctx, id, a!, 'prepare');
    expect(await lessonWorkspace(ctx, id, first)).toMatchObject({ kind: 'job', status: 'queued' });
    expect(await requestLesson(ctx, id, a!, 'prepare')).toBe(first);
    await expect(requestLesson(ctx, id, b!, 'prepare')).rejects.toMatchObject({ code: 'conflict' });
    await expect(requestLesson(outsider, id, a!, 'prepare')).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await lessonPreparation(ctx, id, a!.skillId)).toBe(first);
    expect(await lessonPreparation(outsider, id, a!.skillId)).toBeUndefined();
    await expect(preparationStatus(outsider, id, first)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await cancelJob(outsider, first)).toBe(false);
    expect(await cancelLessonPreparation(ctx, randomUUID(), first)).toBe(false);
    expect(await cancelLessonPreparation(outsider, id, first)).toBe(false);
    expect(await cancelLessonPreparation(ctx, id, first)).toBe(true);
    const second = await requestLesson(ctx, id, b!, 'prepare');
    expect(await requestLesson(ctx, id, b!)).toBe(second);
    expect((await db.select().from(jobs).where(eq(jobs.id, second)))[0]).toMatchObject({
      type: 'lesson.generate',
    });
    expect(await cancelLessonPreparation(ctx, id, second)).toBe(false);
    const third = await requestLesson(ctx, id, a!, 'prepare');
    expect(third).toBe(first);
    const handlers = registerJobHandlers([
      ['lesson.generate', createLessonHandler()],
      ['lesson.prepare', createLessonHandler()],
    ]);
    for (let i = 0; i < 2; i++) await runNextJob(db, 'ahead', handlers);
    expect(await requestLesson(ctx, id, a!)).toBe(third);
    expect(await lessonWorkspace(ctx, id, third)).toMatchObject({ kind: 'ready' });
    expect(await lessonWorkspace(outsider, id, third)).toBeNull();
    expect(await runNextJob(db, 'ahead', handlers)).toBe(false);
  },
);

it('matches the whole original foundation, including edition, scope and task format', () => {
  const card = publicCards[0]!;
  const t = {
    title: card.title,
    exercise: card.foundation,
    criteria: card.criteria,
    format: 'foundation',
    publicCard: card,
    catalogSkill: null,
  };
  expect(exactFoundation(t)).toEqual(card);
  for (const delta of [
    { format: 'task' },
    { exercise: card.extension },
    { criteria: card.criteria.slice(1) },
    { title: '变体' },
    { publicCard: { ...card, version: 999 } },
    { publicCard: { ...card, sourceVersion: 'other' } },
    { catalogSkill: 'other' },
  ])
    expect(exactFoundation({ ...t, ...delta })).toBeUndefined();
});
it('binds approval to exact bytes, public inputs, teaching policy and every cited passage', async () => {
  const spec = await publicCourseSpec(publicCards[0]!.id);
  const edition = await buildPublicEdition(spec, AbortSignal.timeout(10000));
  const body = JSON.stringify(edition);
  const digest = editionHash(body);
  expect(verifyEdition(spec, body, digest)).toBeDefined();
  expect(verifyEdition(spec, body + ' ', digest)).toBeNull();
  expect(verifyEdition({ ...spec, key: 'old' }, body, digest)).toBeNull();
  for (const change of [
    { personalReferences: [] },
    { previousLesson: { id: randomUUID(), title: '私课' } },
    { sourcePassageIds: ['missing'] },
    { target: { exercise: '改题', criteria: ['其他要求'] } },
  ]) {
    const corrupted = JSON.stringify({ ...edition, content: { ...edition.content, ...change } });
    expect(verifyEdition(spec, corrupted, editionHash(corrupted))).toBeNull();
  }
});

databaseTest(
  'publishes an approved pack immediately with fresh ownership and never silently replaces a personal click',
  async ({ db }) => {
    const card = publicCards[0]!;
    const topic = {
      title: card.title,
      exercise: card.foundation,
      criteria: card.criteria,
      format: 'foundation',
      publicCard: card,
      catalogSkill: null,
    };
    const [owner, other] = await db
      .insert(users)
      .values(
        ['pack', 'reader'].map((name) => ({ email: name + '@example.test', displayName: name })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id } = await createProject(ctx, randomUUID(), { title: '通用课', roleId: 'backend' });
    const plan = {
      title: '互联网开发',
      roleName: '后端开发',
      summary: '练习岗位基础',
      bank: null,
      resumeExcerpt: null,
      jdExcerpt: null,
      areas: [
        { title: '基础', topics: [topic] },
        { title: '应用', topics: [{ ...topic, title: '深入学习', exercise: card.extension }] },
      ],
    };
    await db
      .update(projects)
      .set({ intakeSnapshot: { plan, bank: null, model: 'fake', promptRef: 'test' } })
      .where(eq(projects.id, id));
    const source = { kind: 'skill' as const, skillId: 'open.practice1.topic1' };
    const spec = await publicCourseSpec(card.id);
    const pack = await buildPublicEdition(spec, AbortSignal.timeout(10000));
    const env = getEnv();
    const root = await mkdtemp(join(tmpdir(), 'preploop-pack-'));
    const previous = {
      STORAGE_DIR: env.STORAGE_DIR,
      PUBLIC_LESSON_DIGESTS: env.PUBLIC_LESSON_DIGESTS,
    };
    try {
      env.STORAGE_DIR = root;
      const { mkdir } = await import('node:fs/promises');
      await mkdir(join(root, 'public-lessons'));
      const bytes = JSON.stringify({ ...pack, model: 'offline-test-transport' });
      await writeFile(editionPath(spec.key), bytes);
      env.PUBLIC_LESSON_DIGESTS = '';
      await expect(requestLesson(ctx, id, source, 'public')).rejects.toMatchObject({
        code: 'conflict',
      });
      env.PUBLIC_LESSON_DIGESTS = editionHash(bytes);
      const first = await requestLesson(ctx, id, source, 'public');
      expect(await requestLesson(ctx, id, source, 'public')).toBe(first);
      expect(await lessonWorkspace(ctx, id, first)).toMatchObject({
        kind: 'ready',
        course: { skillId: source.skillId, content: { skillId: source.skillId } },
      });
      expect(await lessonWorkspace({ db, ...other! }, id, first)).toBeNull();
      await expect(
        requestLesson(ctx, id, { ...source, skillId: 'open.practice2.topic1' }, 'public'),
      ).rejects.toMatchObject({ code: 'conflict' });
      const regular = await requestLesson(ctx, id, source);
      expect(regular).not.toBe(first);
      expect(await lessonWorkspace(ctx, id, regular)).toMatchObject({
        kind: 'job',
        status: 'queued',
      });
      expect(await db.select().from(llmCalls)).toHaveLength(0);
      await writeFile(editionPath(spec.key), bytes + ' ');
      await expect(requestLesson(ctx, id, source, 'public')).rejects.toMatchObject({
        code: 'conflict',
      });
    } finally {
      Object.assign(env, previous);
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('requires the matching verification receipt when approving a checked edition', async () => {
  const env = getEnv();
  const flags = {
    LESSON_CLAIM_CHECK: env.LESSON_CLAIM_CHECK,
    LESSON_INDEPENDENT_CHECK: env.LESSON_INDEPENDENT_CHECK,
  };
  try {
    env.LESSON_CLAIM_CHECK = 'true';
    env.LESSON_INDEPENDENT_CHECK = 'true';
    const id = publicCards[0]!.id;
    const spec = await publicCourseSpec(id);
    const pack = await buildPublicEdition(spec, AbortSignal.timeout(10000));
    const body = JSON.stringify(pack);
    expect(verifyEdition(spec, body, editionHash(body))?.verification?.steps).toBe(
      pack.content.steps.length,
    );
    for (const verification of [
      undefined,
      { ...pack.verification, steps: 0 },
      { ...pack.verification, digest: 'a'.repeat(64) },
    ]) {
      const damaged = JSON.stringify({ ...pack, verification });
      expect(verifyEdition(spec, damaged, editionHash(damaged))).toBeNull();
    }
    env.LESSON_INDEPENDENT_CHECK = 'false';
    expect((await publicCourseSpec(id)).key).not.toBe(spec.key);
    expect(verifyEdition(spec, body, editionHash(body))).toBeNull();
    await expect(buildPublicEdition(spec, AbortSignal.timeout(10000))).rejects.toThrow('policy');
  } finally {
    Object.assign(env, flags);
  }
});
