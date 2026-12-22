import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { databaseTest } from '../db/testing/database-test';
import { readProject } from '../db/repositories/projects';
import { projects, users } from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { beginIntake, intakeJobType, intakeStatus } from './project-intake';
import { createProgressiveIntakeHandler } from './preparation-sections';
import { saveProjectDocument } from './project-documents';
import { requestLesson } from './lessons';
import { startInterview } from './interviews';
import { practiceGrowthStatus, requestPracticeGrowth } from './practice-growth';

databaseTest(
  'rejects unrelated goals before insert and unrelated replacements before changing the active route',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'one@example.test', displayName: 'User' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const rejected = { code: 'internet_role_required' };
    await expect(beginIntake(ctx, id, { goal: '准备酒店前台面试' })).rejects.toMatchObject(
      rejected,
    );
    expect(await readProject(ctx, id)).toBeUndefined();
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const queue = registerJobHandlers([[intakeJobType, createProgressiveIntakeHandler(generate)]]);
    await beginIntake(ctx, id, { goal: '准备后端开发面试' });
    await runNextJob(db, 'test', queue);
    const current = await readProject(ctx, id);
    expect(current?.intakeSnapshot).toBeTruthy();
    await expect(
      saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
        mode: 'text',
        text: '互联网公司的行政专员',
      }),
    ).rejects.toMatchObject(rejected);
    expect((await readProject(ctx, id))?.currentJdId).toBeNull();
    await saveProjectDocument(ctx, id, 'resume', randomUUID(), {
      mode: 'text',
      text: '曾担任行政专员，后转做开发。',
    });
    await runNextJob(db, 'test', queue);
    expect((await readProject(ctx, id))?.roleLabel).toContain('后端');
  },
);

databaseTest(
  'keeps a former non-internet route readable without generating new interviews or questions',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'one@example.test', displayName: 'User' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID(),
      gid = randomUUID();
    const duties = ['练习烘焙', '选择生豆'];
    const snapshot = {
      bank: null,
      model: 'offline',
      promptRef: 'old',
      plan: {
        bank: null,
        roleName: '咖啡烘焙师',
        summary: '准备工序',
        title: '烘焙',
        resumeExcerpt: null,
        jdExcerpt: null,
        areas: duties.map((title) => ({
          title,
          topics: [
            {
              title,
              duty: title,
              exercise: '你怎么决定下一步？',
              criteria: ['操作', '依据'],
              catalogSkill: null,
            },
          ],
        })),
      },
      sections: {
        generationId: gid,
        audit: 'ready',
        uncertain: [],
        items: duties.map((title) => ({
          title,
          duties: [title],
          priority: 'core',
          jdQuote: null,
          resumeQuote: null,
          status: 'ready',
          requested: false,
        })),
      },
    };
    await db.insert(projects).values({
      id,
      ownerId: ctx.ownerId,
      title: '咖啡',
      roleId: 'open',
      roleConfigVersion: 'old',
      intakeGoal: '咖啡烘焙师',
      intakeSnapshot: snapshot,
    });
    expect(await practiceGrowthStatus(ctx, id, gid)).toBeNull();
    await expect(requestPracticeGrowth(ctx, id, gid)).rejects.toMatchObject({
      code: 'internet_role_required',
    });
    await expect(startInterview(ctx, id, randomUUID())).rejects.toMatchObject({
      code: 'internet_role_required',
    });
    await expect(
      requestLesson(ctx, id, { kind: 'skill', skillId: 'open.practice1.topic1' }),
    ).rejects.toMatchObject({ code: 'internet_role_required' });
    expect((await readProject(ctx, id))?.intakeSnapshot).toEqual(snapshot);
  },
);

databaseTest('unknown work cannot silently turn into a general practice plan', async ({ db }) => {
  const [owner] = await db
    .insert(users)
    .values({ email: 'unknown@example.test', displayName: 'User' })
    .returning();
  const ctx = { db, ownerId: owner!.id },
    id = randomUUID();
  const handler = createProgressiveIntakeHandler(
    createModelAdapter(new FakeLLM(), 'offline').generateStructured,
  );
  await beginIntake(ctx, id, { goal: '我想练面试' });
  await runNextJob(db, 'test', registerJobHandlers([[intakeJobType, handler]]));
  expect(await intakeStatus(ctx, id)).toMatchObject({
    status: 'failed',
    lastError: 'internet_role_required',
  });
  expect((await readProject(ctx, id))?.intakeSnapshot).toBeNull();
});
