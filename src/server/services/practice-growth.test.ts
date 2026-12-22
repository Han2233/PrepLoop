import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { projectPlanVersion } from '../../lib/config-version';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { practicedRouteSkills } from '../db/repositories/interview-practice';
import type { AppDatabase } from '../db/client';
import { databaseTest } from '../db/testing/database-test';
import { jobs, projects, users } from '../db/schema';
import { readProject } from '../db/repositories/projects';
import { readInterview } from '../db/repositories/interviews';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { snapshotSchema } from './project-role';
import {
  createPracticeGrowthHandler,
  growthJobType,
  practiceGrowthStatus,
  requestPracticeGrowth,
} from './practice-growth';
import { createInterviewHandler } from './interview-job';
import {
  interviewCapacity,
  startInterview,
  submitInterviewAnswer,
  interviewJobType,
} from './interviews';

async function setupPlatformProject(db: AppDatabase) {
  const [owner, other] = await db
    .insert(users)
    .values(['one', 'two'].map((n) => ({ displayName: n, email: n + '@example.test' })))
    .returning();
  const ctx = { db, ownerId: owner!.id },
    id = randomUUID(),
    gid = randomUUID();
  const duties = ['制定上线计划', '确认灰度范围'];
  const init = {
    model: 'offline',
    promptRef: 'test',
    bank: null,
    plan: {
      bank: null,
      roleName: '平台运营',
      title: '平台运营',
      summary: '安排平台运营',
      resumeExcerpt: null,
      jdExcerpt: null,
      areas: duties.map((duty) => ({
        title: duty,
        topics: [
          {
            duty,
            title: duty,
            exercise: '为了' + duty + '，要先跟谁沟通？',
            criteria: ['沟通对象', '时间'],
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
        jdQuote: null,
        resumeQuote: null,
        priority: 'core',
        status: 'ready',
        requested: false,
      })),
    },
  };
  await db.insert(projects).values({
    id,
    ownerId: ctx.ownerId,
    title: '平台运营',
    roleId: 'open',
    roleConfigVersion: projectPlanVersion(id),
    intakeGoal: '平台运营',
    intakeSnapshot: init,
  });
  return { ctx, id, gid, other, duties, init };
}

databaseTest(
  'practice growth coalesces requests, appends and keeps an active plan pinned',
  async ({ db }) => {
    const { ctx, id, gid, other, duties, init } = await setupPlatformProject(db);
    const request = () => requestPracticeGrowth(ctx, id, gid);
    const inspect = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    const status = () => practiceGrowthStatus(ctx, id, gid);
    expect(await status()).toEqual({ status: 'idle', added: 0 });
    await expect(
      requestPracticeGrowth({ ...ctx, ownerId: other!.id }, id, gid),
    ).rejects.toMatchObject({ code: 'project_not_found' });
    await expect(requestPracticeGrowth(ctx, id, randomUUID())).rejects.toMatchObject({
      code: 'conflict',
    });
    const mock = randomUUID();
    await startInterview(ctx, id, mock, { session: { round: 'combined', minutes: 30 } });
    const before = (await readInterview(ctx, id, mock))!.state.plan;
    await Promise.all([request(), request()]);
    expect((await status())?.status).toBe('pending');
    const queued = () => db.select().from(jobs).where(eq(jobs.type, growthJobType));
    expect(await queued()).toHaveLength(1);
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const run = () =>
      runNextJob(
        db,
        'growth-test',
        registerJobHandlers([[growthJobType, createPracticeGrowthHandler(generate)]]),
      );
    expect(await run()).toBe(true);
    const after = await inspect();
    expect((await status())?.status).toBe('ready');
    expect(after.sections?.growth?.added).toBeGreaterThan(0);
    expect(await interviewCapacity(ctx, id)).toBe(2 + after.sections!.growth!.added);
    expect((await readInterview(ctx, id, mock))!.state.plan).toEqual(before);
    expect(after.plan.areas[0]!.topics[0]).toEqual(init.plan.areas[0]!.topics[0]);
    const extra = after.plan.areas.flatMap((a) => a.topics).filter((t) => t.expansion);
    expect(extra.every((t) => !!t.readyCall && t.duty && duties.includes(t.duty))).toBe(true);
    await request();
    await run();
    expect((await inspect()).sections?.growth?.batch).toBe(2);
    await request();
    await db
      .update(projects)
      .set({
        intakeSnapshot: { ...init, sections: { ...init.sections, generationId: randomUUID() } },
      })
      .where(eq(projects.id, id));
    expect(await run()).toBe(true);
    expect(await interviewCapacity(ctx, id)).toBe(2);
    expect((await inspect()).sections?.growth).toBeUndefined();
  },
);

databaseTest(
  'enqueues only after an independent professional answer and preserves pending scopes',
  async ({ db }) => {
    const { ctx, id, gid, other } = await setupPlatformProject(db);
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const interviews = registerJobHandlers([[interviewJobType, createInterviewHandler(generate)]]);
    const growth = registerJobHandlers([[growthJobType, createPracticeGrowthHandler(generate)]]);
    const interview = async (areaId: string, intent: 'expand' | 'review') => {
      const sessionId = randomUUID();
      await startInterview(ctx, id, sessionId, {
        session: { round: 'professional', minutes: 15, areaId, intent },
      });
      expect(await runNextJob(db, 'answer', interviews)).toBe(true);
      await submitInterviewAnswer(
        ctx,
        id,
        sessionId,
        1,
        '我会和研发确认放量比例。',
        undefined,
        true,
      );
    };
    await interview('practice1', 'review');
    expect((await practiceGrowthStatus(ctx, id, gid))?.status).toBe('idle');
    await interview('practice1', 'expand');
    await interview('practice2', 'expand');
    expect((await practicedRouteSkills(ctx, id, projectPlanVersion(id))).size).toBe(2);
    expect(
      (await practicedRouteSkills({ ...ctx, ownerId: other!.id }, id, projectPlanVersion(id))).size,
    ).toBe(0);
    const inspect = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    expect((await inspect()).sections?.growthRequests?.map((r) => r.area)).toEqual([0, 1]);
    expect(await runNextJob(db, 'growth1', growth)).toBe(true);
    expect((await inspect()).plan.areas.map((a) => a.topics.length)).toEqual([4, 1]);
    expect((await practiceGrowthStatus(ctx, id, gid))?.status).toBe('pending');
    expect(await runNextJob(db, 'growth2', growth)).toBe(true);
    expect((await inspect()).plan.areas.map((a) => a.topics.length)).toEqual([4, 4]);
    expect((await practiceGrowthStatus(ctx, id, gid))?.status).toBe('ready');
    expect(await runNextJob(db, 'done', growth)).toBe(false);
  },
);
