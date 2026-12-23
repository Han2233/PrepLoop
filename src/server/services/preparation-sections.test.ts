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
    let update: ReturnType<typeof saveProjectDocument> | undefined;
    await runNextJob(
      db,
      'test',
      registerJobHandlers([
        [
          sectionJobType,
          createSectionHandler(async (input) => {
            await (update ??= saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
              mode: 'text',
              text: '电商运营。核对活动页。',
            }));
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
    const basics = old.plan.areas.find((area) => area.title === '岗位基础');
    expect(basics?.topics).toHaveLength(2);
    expect(basics?.topics[0]).toMatchObject({
      duty: '活动评估与自然增长',
      format: 'foundation',
      publicCard: { id: 'operations.conversion-impact' },
    });
    expect(old.sections?.items.find((item) => item.title === '岗位基础')).toMatchObject({
      priority: 'extra',
      jdQuote: null,
      resumeQuote: null,
    });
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

databaseTest(
  'makes a relevant public practice question available before the model runs',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'warmup@example.test', displayName: 'Warmup' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const id = randomUUID();
    await beginIntake(ctx, id, { goal: '准备数据分析师岗位。' });
    const before = await readProject(ctx, id);
    expect(before?.intakeSnapshot).toBeNull();
    const { preparationWarmup } = await import('./project-intake');
    expect(await preparationWarmup(ctx, before!)).toBeUndefined();
    await saveProjectDocument(ctx, id, 'resume', randomUUID(), {
      mode: 'text',
      text: '以前做过 RAG 文档分段。',
    });
    expect(await preparationWarmup(ctx, (await readProject(ctx, id))!)).toBeUndefined();
    await saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
      mode: 'text',
      text: '数据分析师。负责 A/B test、随机分组和实验归因。',
    });
    const warmup = await preparationWarmup(ctx, (await readProject(ctx, id))!);
    expect(warmup).toMatchObject({ id: 'data.experiment-assignment', version: 1 });
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.outline': [
          reply({
            ...outline,
            roleName: '数据分析师',
            starter: null,
            sections: [
              { ...outline.sections[0]!, title: '实验归因', duties: ['随机分组和实验归因'] },
              { ...outline.sections[1]!, title: '数据导出', duties: ['保存实验分析结果'] },
            ],
          }),
        ],
      }),
      'offline',
    ).generateStructured;
    const workers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
    ]);
    for (let i = 0; i < 3; i++) await runNextJob(db, 'test', workers);
    const published = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    const first = published.plan.areas[0]!.topics[0];
    expect(first).toMatchObject({
      exercise: warmup!.foundation,
      publicCard: { id: warmup!.id, version: warmup!.version },
      practiceId: published.sections!.firstSkillId,
    });
    expect(first?.readyCall).toBeUndefined();
  },
);

databaseTest(
  'publishes a faster chapter while another model call is still running and rejects duplicates',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'parallel@example.test', displayName: 'Parallel' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const id = randomUUID();
    await beginIntake(ctx, id, { goal: '产品运营' });
    const question = '发布新的转化目标前，你会怎样确认团队使用相同的统计定义？';
    const generate = createModelAdapter(
      new FakeLLM({
        'planner.outline': [reply(outline)],
        // The faster core section arrives first, and the slower one repeats the same question.
        'planner.expand_section': [
          ...[duties[0]!, duties[1]!].map((duty) =>
            reply({ topics: [{ ...exercise(duty), exercise: question }] }),
          ),
          reply({ topics: [exercise(duties[1]!)] }),
        ],
      }),
      'offline',
    ).generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
    ]);
    await runNextJob(db, 'test', handlers);
    const slow = Promise.withResolvers<void>();
    const fast = Promise.withResolvers<void>();
    let started = 0;
    let jobSettled = false;
    const sectionJob = runNextJob(
      db,
      'test',
      registerJobHandlers([
        [
          sectionJobType,
          createSectionHandler(async (input) => {
            if (input.purpose !== 'planner.expand_section') return generate(input);
            if (++started === 1) {
              await slow.promise;
            } else fast.resolve();
            return generate(input);
          }),
        ],
      ]),
    ).finally(() => {
      jobSettled = true;
    });
    try {
      await Promise.race([
        fast.promise,
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Second section started too late')), 1000).unref();
        }),
      ]);
      await vi.waitFor(async () => {
        const snapshot = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
        expect(snapshot.sections!.items.filter((item) => item.status === 'ready')).toHaveLength(1);
        expect(snapshot.sections!.items.filter((item) => item.status === 'running')).toHaveLength(
          1,
        );
        expect(jobSettled).toBe(false);
      });
    } finally {
      slow.resolve();
      await sectionJob;
    }
    const final = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    expect(
      final.plan.areas
        .flatMap((area) => area.topics)
        .filter((topic) => topic.exercise === question),
    ).toHaveLength(1);
    expect(final.sections!.items.slice(0, 2).map((item) => item.status)).toEqual([
      'ready',
      'ready',
    ]);
  },
);

databaseTest(
  'preserves valid items and regenerates only missing duties with separate question provenance',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'partial-sections@example.test', displayName: 'Partial section' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const id = randomUUID();
    const missing = '核对表单提交后的数据状态';
    const unsupported = '接管样式设计';
    await beginIntake(ctx, id, { goal: '准备产品运营岗位。' });
    const adapted = createModelAdapter(
      new FakeLLM({
        'planner.outline': [
          reply({
            ...outline,
            sections: [
              outline.sections[0],
              { ...outline.sections[1], duties: [duties[1]!, missing] },
            ],
          }),
        ],
        'planner.expand_section': [
          reply({
            topics: [
              exercise(duties[1]!),
              { ...exercise(missing), format: 'experience' },
              exercise(unsupported),
            ],
          }),
          reply({ topics: [exercise(duties[0]!)] }),
          reply({ topics: [exercise(missing)] }),
        ],
      }),
      'offline',
    ).generateStructured;
    const requests: { missingDuties?: string[] }[] = [];
    const generate: typeof adapted = (request) => {
      if (request.purpose === 'planner.expand_section')
        requests.push(JSON.parse(request.messages[0]!.content));
      return adapted(request);
    };
    const handlers = registerJobHandlers([
      [intakeJobType, createProgressiveIntakeHandler(generate)],
      [sectionJobType, createSectionHandler(generate)],
    ]);
    for (let i = 0; i < 4; i++) await runNextJob(db, 'test', handlers);
    const snapshot = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    expect(snapshot.sections?.items[1]?.status).toBe('ready');
    const topics = snapshot.plan.areas[1]!.topics;
    expect(topics.map((topic) => topic.duty)).toEqual([duties[1], missing]);
    expect(requests.map(({ missingDuties }) => missingDuties)).toEqual([
      undefined,
      undefined,
      [missing],
    ]);
    expect(new Set(topics.map((topic) => topic.readyCall?.invocationId)).size).toBe(2);
  },
);
