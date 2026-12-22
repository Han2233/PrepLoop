import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { databaseTest } from '../db/testing/database-test';
import { readProject } from '../db/repositories/projects';
import { eq } from 'drizzle-orm';
import { jobs, users } from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { beginIntake, intakeJobType } from './project-intake';
import { saveProjectDocument } from './project-documents';
import { snapshotSchema } from './project-role';
import {
  createProgressiveIntakeHandler,
  createSectionHandler,
  sectionJobType,
  requestSection,
  sectionQueueStopped,
} from './preparation-sections';

const exercise = (duty: string) => ({
  duty,
  title: duty,
  exercise: '假设需要' + duty + '，如何安排人手确保今天完成？',
  knowledge: '明确截止时间和分工。',
  criteria: ['说明分工', '核对截止时间'],
});
const duties = ['核对产品运营申请', '规划上线', '复核转化数据'];
const outline = {
  title: '准备练习',
  roleName: '产品运营',
  summary: '练习产品运营',
  resumeExcerpt: null,
  jdExcerpt: null,
  sections: duties.map((duty, i) => ({
    title: duty,
    duties: [duty],
    priority: i === 2 ? 'extra' : 'core',
    jdQuote: null,
    resumeQuote: null,
  })),
  starter: exercise(duties[0]!),
};
const reply = (value: unknown) => ({ content: JSON.stringify(value) });

databaseTest(
  'publishes the first question, skips a failed section, retries only that section and audits once',
  async ({ db }) => {
    const [owner, stranger] = await db
      .insert(users)
      .values(['one', 'two'].map((n) => ({ email: n + '@example.test', displayName: n })))
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const snapshot = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    await beginIntake(ctx, id, { goal: '产品运营' });
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.outline': [reply(outline)],
        'planner.expand_section': [
          { fail: true },
          reply({ topics: [exercise(duties[1]!)] }),
          reply({ topics: [exercise(duties[0]!)] }),
          reply({ topics: [exercise(duties[2]!)] }),
        ],
        'planner.audit_sections': [
          reply({
            gaps: [
              exercise(duties[0]!),
              { ...exercise('处理变更'), exercise: '假设计划突然取消，第一步需要通知谁？' },
            ],
            uncertain: ['交付时间待确认'],
          }),
        ],
      }),
      'offline',
    ).generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
      [sectionJobType, createSectionHandler(generate)],
    ]);
    const run = () => runNextJob(db, 'test', handlers);
    await run();
    const initial = await snapshot();
    const gid = initial.sections!.generationId;
    expect(initial.plan.areas.map((a) => a.topics.length)).toEqual([1, 0, 0]);
    expect(initial.sections?.firstSkillId).toBeTruthy();
    await expect(
      requestSection({ ...ctx, ownerId: stranger!.id }, id, gid, 2),
    ).rejects.toMatchObject({ code: 'project_not_found' });
    await requestSection(ctx, id, gid, 2);
    await requestSection(ctx, id, gid, 2);
    await run();
    expect((await snapshot()).sections!.items[2]?.status).toBe('failed');
    await run();
    await run();
    expect((await snapshot()).sections!.items.map((i) => i.status)).toEqual([
      'ready',
      'ready',
      'failed',
    ]);
    expect(await run()).toBe(false);
    await requestSection(ctx, id, gid, 2);
    await run();
    await run();
    const final = await snapshot();
    expect(final.plan.areas.map((a) => a.topics.length)).toEqual([1, 1, 1, 1]);
    expect(final.plan.areas[0]!.topics).toEqual(initial.plan.areas[0]!.topics);
    expect(final.sections).toMatchObject({ audit: 'ready', uncertain: ['交付时间待确认'] });
    expect(await run()).toBe(false);
  },
);

databaseTest(
  'an old section cannot publish after a document edit, even during generation',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'one@example.test', displayName: 'One' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const snapshot = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    await beginIntake(ctx, id, { goal: '产品助理' });
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const handler = createProgressiveIntakeHandler(generate);
    const run = () => runNextJob(db, 'test', registerJobHandlers([[intakeJobType, handler]]));
    await run();
    const old = await snapshot();
    await runNextJob(
      db,
      'test',
      registerJobHandlers([
        [
          sectionJobType,
          createSectionHandler(async (input) => {
            await saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
              mode: 'text',
              text: '电商运营。核对活动页。',
            });
            return generate(input);
          }),
        ],
      ]),
    );
    expect((await snapshot()).plan).toEqual(old.plan);
    await run();
    const revised = await snapshot();
    expect(revised.sections!.generationId).not.toBe(old.sections!.generationId);
    expect(revised.plan.roleName).toBe('电商运营');
    await requestSection(ctx, id, old.sections!.generationId, 1);
    expect(await snapshot()).toEqual(revised);
  },
);

databaseTest(
  'recovers a stopped queue and retries the audit without rebuilding the catalog or exercises',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'bank@example.test', displayName: 'One' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const snapshot = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    await beginIntake(ctx, id, { goal: '后端开发' });
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.audit_sections': [{ fail: true }, reply({ gaps: [], uncertain: [] })],
      }),
      'offline',
    ).generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
      [sectionJobType, createSectionHandler(generate)],
    ]);
    const run = () => runNextJob(db, 'test', handlers);
    await run();
    const initial = await snapshot();
    const progress = initial.sections!;
    expect(initial.bank?.roleId).toBe('backend');
    await db
      .update(jobs)
      .set({ status: 'failed', lastError: 'lease_expired' })
      .where(eq(jobs.type, sectionJobType));
    expect(await sectionQueueStopped(ctx, id, progress)).toBe(true);
    await requestSection(ctx, id, progress.generationId, -2);
    expect(await sectionQueueStopped(ctx, id, progress)).toBe(false);
    await run();
    await run();
    await run();
    const complete = await snapshot();
    expect(complete.sections?.audit).toBe('failed');
    await requestSection(ctx, id, progress.generationId, -1);
    await requestSection(ctx, id, progress.generationId, -1);
    await run();
    const audited = await snapshot();
    expect(audited.sections?.audit).toBe('ready');
    expect(audited.plan).toEqual(complete.plan);
    expect(audited.bank).toEqual(initial.bank);
    expect(await run()).toBe(false);
  },
);

databaseTest(
  'keeps grounded sections on a local change and discards unsupported exercises',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'edit@example.test', displayName: 'Edit' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const snapshot = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    const jd = duties.join('。');
    const spec = outline.sections.map((item) => ({ ...item, jdQuote: item.title }));
    const changed = [
      spec[0],
      { ...spec[1], duties: ['调整上线范围'], jdQuote: '调整上线范围' },
      { ...spec[2], title: '检查埋点', duties: ['检查埋点'], jdQuote: '检查埋点' },
    ];
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.outline': [
          reply({ ...outline, sections: spec, jdExcerpt: jd }),
          reply({ ...outline, sections: changed }),
        ],
      }),
      'offline',
    ).generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
      [sectionJobType, createSectionHandler(generate)],
    ]);
    const run = () => runNextJob(db, 'test', handlers);
    await beginIntake(ctx, id, { goal: jd });
    for (let i = 0; i < 5; i++) await run();
    const old = await snapshot();
    expect(old.sections?.audit).toBe('ready');
    await saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
      mode: 'text',
      text: '核对产品运营申请。调整上线范围。检查埋点',
    });
    await run();
    const changedPlan = await snapshot();
    expect(changedPlan.sections?.changes).toEqual({
      added: ['检查埋点'],
      changed: ['规划上线'],
      removed: ['复核转化数据'],
    });
    expect(changedPlan.plan.areas[0]).toEqual(old.plan.areas[0]);
    expect(changedPlan.plan.areas.slice(1).flatMap((a) => a.topics)).toEqual([]);
    expect(changedPlan.sections?.items.map((i) => i.status)).toEqual([
      'ready',
      'pending',
      'pending',
    ]);
  },
);

databaseTest(
  'retains the explicit goal for the audit and recovers a rejected starter without redoing the directory',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'partial@example.test', displayName: 'User' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    const goal = '我想练产品运营沟通。';
    const jd = '协助核对产品运营申请、规划上线和复核转化数据。';
    await beginIntake(ctx, id, { goal: goal + jd });
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.outline': [
          reply({ ...outline, jdExcerpt: jd, starter: { exercise: '没给条件' } }),
        ],
      }),
      'offline',
    ).generateStructured;
    let seen = '';
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
      [
        sectionJobType,
        createSectionHandler((input) => {
          if (input.purpose === 'planner.audit_sections') seen = String(input.messages[0]?.content);
          return generate(input);
        }),
      ],
    ]);
    const run = () => runNextJob(db, 'test', handlers);
    const snapshot = async () => snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    await run();
    expect((await snapshot()).sections?.firstSkillId).toBeUndefined();
    await run();
    expect((await snapshot()).sections?.firstSkillId).toBeTruthy();
    await run();
    await run();
    await run();
    expect(JSON.parse(seen)).toMatchObject({ goal, jd });
  },
);

databaseTest('a slow optional catalog cannot hold back a valid question', async ({ db }) => {
  const [user] = await db
    .insert(users)
    .values({ email: 'timeout@example.test', displayName: 'One' })
    .returning();
  const ctx = { db, ownerId: user!.id },
    id = randomUUID();
  await beginIntake(ctx, id, { goal: '后端开发' });
  const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
  try {
    await runNextJob(
      db,
      'test',
      registerJobHandlers([[intakeJobType, createProgressiveIntakeHandler(generate)]]),
    );
    expect(timeout).toHaveBeenCalledWith(8000);
    const snapshot = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    expect(snapshot.sections?.firstSkillId).toBeTruthy();
    expect(snapshot.bank).toBeNull();
  } finally {
    timeout.mockRestore();
  }
});
