import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { JobLeaseLost } from '../jobs/queue';
import { generationParams } from '../ai/config';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { jobs, lessons, llmCalls, projects, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createProject } from './projects';
import { bankSnapshot } from './project-role';
import { loadRoleConfig } from '../content/load-role-config';
import { createLessonHandler } from './lesson-job';
import { lessonProgressSchema } from '../pipelines/lesson';
import { lessonJobType, readLesson, requestLesson, resolveLesson } from './lessons';
import { lessonWorkspace } from './lesson-workspace';
import { cancelJob, enqueueJob } from './jobs';

databaseTest(
  'publishes one owned lesson after a retry and keeps other users and projects isolated',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(['one', 'two'].map((name) => ({ email: name + '@example.test', displayName: name })))
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! },
      outsider = { db, ...other! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'ai_app',
    });
    const source = { kind: 'skill', skillId: 'ai_app.rag.retrieval' } as const;
    await expect(requestLesson(outsider, projectId, source)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      requestLesson(ctx, projectId, { ...source, skillId: 'backend.cache.invalidation' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const archived = await resolveLesson(ctx, projectId, source, 1);
    const role = await loadRoleConfig('ai_app');
    expect(archived.basis).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            projectId,
            source,
            role.version,
            role.rubricVersion,
            '5',
            { ...generationParams('lesson.generate', 'json_object'), reasoningEffort: 'high' },
            archived.input.materials,
            archived.input.retrieval,
          ]),
        )
        .digest('hex'),
    );
    const [id, duplicate] = await Promise.all([
      requestLesson(ctx, projectId, source),
      requestLesson(ctx, projectId, source),
    ]);
    expect(duplicate).toBe(id);
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      status: 'queued',
      source,
      generation: { status: 'queued', step: 'start', revisions: 0, checkedPractice: false },
      typical: null,
    });
    expect(await lessonWorkspace(outsider, projectId, id)).toBeNull();
    const otherProject = await createProject(ctx, randomUUID(), {
      title: '第二个项目',
      roleId: 'ai_app',
    });
    expect(await lessonWorkspace(ctx, otherProject.id, id)).toBeNull();
    const execute = (fake: FakeLLM) =>
      runNextJob(
        db,
        'lesson-test',
        registerJobHandlers([
          [
            lessonJobType,
            createLessonHandler(createModelAdapter(fake, 'test-model').generateStructured),
          ],
        ]),
      );
    // Reject both the continuation and the fallback full draft.
    await execute(
      new FakeLLM({ 'lesson.generate': Array.from({ length: 4 }, () => ({ content: '{}' })) }),
    );
    expect(await readLesson(ctx, projectId, id)).toBeNull();
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      status: 'failed',
    });
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    await execute(new FakeLLM());
    expect(await readLesson(ctx, projectId, id)).toMatchObject({
      id,
      source,
      skillId: source.skillId,
      learningTaskId: null,
      model: 'fake',
    });
    expect(await readLesson(outsider, projectId, id)).toBeNull();
    expect(await readLesson(ctx, randomUUID(), id)).toBeNull();
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    expect(await execute(new FakeLLM())).toBe(false);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(job).toMatchObject({ status: 'succeeded', state: { lessonId: id } });
    await enqueueJob(outsider, {
      type: lessonJobType,
      idempotencyKey: randomUUID(),
      payload: job!.payload,
    });
    await execute(new FakeLLM());
    expect(await db.select().from(lessons)).toHaveLength(1);
    expect(
      await db.select().from(llmCalls).where(eq(llmCalls.ownerId, outsider.ownerId)),
    ).toHaveLength(0);
  },
);

databaseTest(
  'publishes the original open-role exercise and resumes an interrupted audit',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'planner@example.test', displayName: 'planner' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '项目管理练习',
      roleId: 'backend',
    });
    const task = {
      title: '选择供应方案',
      exercise: '对照两家供应商的交货期，写出选择和无法按时交付时要确认的条件。',
      criteria: ['用交货期说明选择。', '指出能改变决定的约束。'],
      catalogSkill: null,
    };
    await db
      .update(projects)
      .set({
        intakeGoal: '准备云平台产品经理面试，想先看示范。候选人履历节选。目标岗位职责节选。',
        intakeSnapshot: {
          plan: {
            title: '云平台产品经理练习',
            roleName: '云平台产品经理',
            summary: '练习排定优先级和解释取舍。',
            bank: null,
            resumeExcerpt: '候选人履历节选。',
            jdExcerpt: '目标岗位职责节选。',
            areas: [
              { title: '供应决策', topics: [task] },
              { title: '风险判断', topics: [{ ...task, title: '决定是否改期' }] },
            ],
          },
          bank: null,
          promptRef: 'planner.intake@sample',
          model: 'fake',
        },
      })
      .where(eq(projects.id, projectId));
    const id = await requestLesson(ctx, projectId, {
      kind: 'skill',
      skillId: 'open.practice1.topic1',
    });
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      warmup: { exercise: task.exercise, criteria: task.criteria },
    });
    const handlers = (transport: FakeLLM) =>
      registerJobHandlers([
        [
          lessonJobType,
          createLessonHandler(createModelAdapter(transport, 'fake').generateStructured),
        ],
      ]);
    await runNextJob(
      db,
      'interrupt',
      handlers(new FakeLLM({ 'lesson.audit': [{ content: '{}' }, { content: '{}' }] })),
    );
    const [unfinished] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(unfinished).toMatchObject({
      status: 'queued',
      step: 'auditing',
      state: { initial: { output: { title: task.title + '练习' } } },
    });
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, id));
    await requestLesson(ctx, projectId, { kind: 'skill', skillId: 'open.practice1.topic1' });
    await runNextJob(db, 'resume', handlers(new FakeLLM({ 'lesson.generate': [] })));
    const lesson = await readLesson(ctx, projectId, id);
    expect(lesson?.content.target).toEqual({ exercise: task.exercise, criteria: task.criteria });
    expect(lesson?.retrieval.hits).toEqual([]);
    const attempts = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, id));
    expect(attempts.filter((row) => row.purpose === 'lesson.generate')).toHaveLength(1);
    expect(
      attempts.filter((row) => row.purpose === 'lesson.audit' && row.status === 'succeeded'),
    ).toHaveLength(1);

    const source = { kind: 'skill', skillId: 'open.practice1.topic1' } as const;
    expect((await resolveLesson(ctx, projectId, source)).input.materials.requirements).toEqual([]);
    expect((await resolveLesson(ctx, projectId, source)).input.materials.learnerGoal).toBe(
      '准备云平台产品经理面试，想先看示范。',
    );
    const next = { kind: 'skill', skillId: 'open.practice2.topic1' } as const;
    const noPredecessor = await resolveLesson(ctx, projectId, next, 4, null);
    expect(noPredecessor.input.materials.sequence?.previous).toEqual({
      title: task.title,
      exercise: task.exercise,
    });
    const followingId = await requestLesson(ctx, projectId, next);
    const [following] = await db.select().from(jobs).where(eq(jobs.id, followingId));
    expect(following?.payload).toMatchObject({ version: 5, previousLessonId: id });
    const pinned = await resolveLesson(ctx, projectId, next, 4, id);
    expect(pinned.sourceHash).not.toBe(noPredecessor.sourceHash);
    expect(pinned.input.materials.sequence?.previous?.lesson?.teaching[0]?.narration).toBe(
      lesson?.content.steps[0]?.narration,
    );
    const oldPlan = await resolveLesson(ctx, projectId, next, 3);
    expect(oldPlan.input.materials.sequence).toBeUndefined();
    await expect(resolveLesson(ctx, projectId, next, 4, randomUUID())).rejects.toMatchObject({
      code: 'not_found',
    });
    await runNextJob(db, 'following', handlers(new FakeLLM()));
    const followingLesson = await readLesson(ctx, projectId, followingId);
    expect(followingLesson?.content.previousLesson).toEqual({ id, title: task.title });
    expect(await requestLesson(ctx, projectId, next)).toBe(followingId);

    const prior = await resolveLesson(ctx, projectId, source, 2);
    expect(prior.input.materials.learnerGoal).toBeUndefined();
    expect(prior.sourceHash).not.toBe((await resolveLesson(ctx, projectId, source)).sourceHash);
    const priorId = await enqueueJob(ctx, {
      type: lessonJobType,
      idempotencyKey: prior.basis,
      payload: { projectId, source, basis: prior.basis, version: 2, sourceHash: prior.sourceHash },
    });
    await runNextJob(db, 'previous', handlers(new FakeLLM()));
    expect((await readLesson(ctx, projectId, priorId))?.content.target).toEqual(
      lesson?.content.target,
    );
    const legacy = await resolveLesson(ctx, projectId, source, 1);
    const legacyId = await enqueueJob(ctx, {
      type: lessonJobType,
      idempotencyKey: legacy.basis,
      payload: { projectId, source, basis: legacy.basis },
    });
    await runNextJob(db, 'legacy', handlers(new FakeLLM()));
    expect((await readLesson(ctx, projectId, legacyId))?.content.target).toEqual(
      lesson?.content.target,
    );
    expect((await resolveLesson(ctx, projectId, next, 4, id)).sourceHash).toBe(pinned.sourceHash);
    expect((await resolveLesson(ctx, projectId, next, 4, null)).sourceHash).toBe(
      noPredecessor.sourceHash,
    );
    const otherProject = await createProject(ctx, randomUUID(), {
      title: '另一路线',
      roleId: 'backend',
    });
    const [originalProject] = await db.select().from(projects).where(eq(projects.id, projectId));
    await db
      .update(projects)
      .set({ intakeSnapshot: originalProject!.intakeSnapshot })
      .where(eq(projects.id, otherProject.id));
    await expect(resolveLesson(ctx, otherProject.id, next, 4, id)).rejects.toMatchObject({
      code: 'not_found',
    });
  },
);

databaseTest(
  'starts a fresh draft on manual retry after reaching the review limit',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'quality@example.test', displayName: 'quality' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const id = await requestLesson(ctx, projectId, source);
    const run = (fake: FakeLLM) =>
      runNextJob(
        db,
        'quality',
        registerJobHandlers([
          [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
        ]),
      );
    await run(new FakeLLM({ 'lesson.audit': [{ content: '{}' }, { content: '{}' }] }));
    const [checkpoint] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(checkpoint!.state.diagnostics).toMatchObject({
      counts: { constraint: 2, schemaAt: { checks: 2 } },
    });
    const draft = lessonProgressSchema.parse(checkpoint!.state).initial.output;
    const { input } = await resolveLesson(ctx, projectId, source);
    const rejecting = {
      delivery: { condition: null, spoken: [[], []] },
      reading: { opening: [], comparison: null },
      timeCheck: null,
      checks: input.materials.criteria.map((_, i) => ({
        criterion: i + 1,
        task: null,
        evidence: '没有实际要求交出结果。',
      })),
      moreIssues: false,
      edits: [
        {
          verify: '检验是否要求作答。',
          related: [],
          quote: draft.title,
          instruction: '补上一道要求学员交付成果的题。',
        },
      ],
    };
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, id));
    await run(
      new FakeLLM({
        'lesson.audit': Array.from({ length: 3 }, (_, i) => ({
          content: JSON.stringify({
            ...rejecting,
            rechecks: i
              ? [{ prior: 1, outcome: 'open', line: null, edit: 1, reason: '仍未达到要求。' }]
              : [],
          }),
        })),
        'lesson.revise': [1, 2].map((n) => ({
          content: JSON.stringify({
            ...draft,
            steps: draft.steps.map((s, i) =>
              i === 1 ? { ...s, body: s.body + '第' + n + '次修改。' } : s,
            ),
          }),
        })),
      }),
    );
    const [rejected] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(rejected).toMatchObject({
      status: 'failed',
      step: 'review_failed',
      lastError: 'lesson_quality_review',
    });
    expect(lessonProgressSchema.parse(rejected!.state).revisions).toHaveLength(2);
    expect(await readLesson(ctx, projectId, id)).toBeNull();
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    await run(new FakeLLM());
    expect(await readLesson(ctx, projectId, id)).not.toBeNull();
    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, id));
    expect(calls.filter((c) => c.purpose === 'lesson.generate')).toHaveLength(2);
  },
);

databaseTest(
  'selects cited passages for the lesson goal across public role libraries',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'sources@example.test', displayName: 'sources' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '服务与助手',
      roleId: 'backend',
    });
    const bank = await loadRoleConfig('backend');
    const tool = {
      title: '工具参数校验',
      exercise: '工具缺少必填参数时，如何向用户追问并检查数据类型和业务约束？',
      criteria: ['说出执行前需要核对的参数', '区分参数缺失和业务约束不满足'],
      catalogSkill: null,
    };
    await db
      .update(projects)
      .set({
        intakeGoal: '为一场综合面试做准备',
        intakeSnapshot: {
          bank: bankSnapshot(bank),
          model: 'fake',
          promptRef: 'planner.intake@sample',
          plan: {
            title: '服务与助手',
            roleName: '服务开发',
            summary: '练习两种判断',
            bank: 'backend',
            resumeExcerpt: null,
            jdExcerpt: null,
            areas: [
              { title: '工具', topics: [tool] },
              {
                title: '数据库',
                topics: [
                  {
                    ...tool,
                    title: '事务边界',
                    exercise:
                      '在 PostgreSQL 事务块中执行两次更新，COMMIT 前连接断开，两次更新的结果是什么？',
                    criteria: ['说出一起提交或回滚的边界', '区分未提交和提交后的读写'],
                    catalogSkill: 'backend.database.transactions',
                  },
                ],
              },
            ],
          },
        },
      })
      .where(eq(projects.id, projectId));
    const source = { kind: 'skill' as const, skillId: 'backend.practice1.topic1' };
    const resolved = await resolveLesson(ctx, projectId, source);
    const hit = 'card.ai_app.required-tool-arguments#p2';
    const at = resolved.publicCandidates?.hits.findIndex((h) => h.passageId === hit) ?? -1;
    expect(at).toBeGreaterThanOrEqual(0);
    const legacy = await resolveLesson(ctx, projectId, source, 4);
    expect(legacy.publicCandidates).toBeUndefined();
    expect(legacy.input.retrieval.hits.every((h) => h.cardId.startsWith('card.backend.'))).toBe(
      true,
    );
    const tagged = { kind: 'skill' as const, skillId: 'backend.database.transactions' };
    expect((await resolveLesson(ctx, projectId, tagged)).basis).toBe(
      (await resolveLesson(ctx, projectId, tagged, 4)).basis,
    );
    const id = await requestLesson(ctx, projectId, source);
    expect(await lessonWorkspace(ctx, projectId, id)).not.toHaveProperty('brief');
    const fake = new FakeLLM({
      'lesson.select_sources': [{ content: JSON.stringify({ passages: [at + 1] }) }],
      'lesson.audit': [{ content: '{}' }, { content: '{}' }],
    });
    await runNextJob(
      db,
      'sources',
      registerJobHandlers([
        [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
      ]),
    );
    const [paused] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(paused).toMatchObject({
      step: 'auditing',
      payload: { version: 5, publicCandidates: resolved.publicCandidates },
      state: { sourceSelection: { passages: [at + 1] } },
    });
    expect(paused?.payload).not.toHaveProperty('staged');
    expect(paused?.state).not.toHaveProperty('opening');
    const selected = resolved.publicCandidates!.hits[at]!;
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      brief: {
        text: selected.text,
        reference: { title: selected.sourceTitle, url: selected.sourceUrl },
      },
    });
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, id));
    const resume = createModelAdapter(
      new FakeLLM({ 'lesson.select_sources': [], 'lesson.generate': [] }),
      'fake',
    ).generateStructured;
    await runNextJob(
      db,
      'resume-sources',
      registerJobHandlers([[lessonJobType, createLessonHandler(resume)]]),
    );
    const lesson = await readLesson(ctx, projectId, id);
    expect(lesson?.content.sourcePassageIds).toEqual([hit]);
    expect(lesson?.retrieval.hits.map((h) => h.passageId)).toEqual([hit]);
    expect(lesson?.retrieval.hits[0]).toMatchObject({
      cardVersion: expect.any(String),
      sourceUrl: expect.stringContaining('https://'),
    });
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
  },
);

databaseTest(
  'rechecks a previously rejected course instead of publishing unclassified findings',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'notes@example.test', displayName: 'notes' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const run = (fake: FakeLLM) =>
      runNextJob(
        db,
        'notes',
        registerJobHandlers([
          [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
        ]),
      );
    const { input } = await resolveLesson(ctx, projectId, source);
    const audit = (draftTitle: string, task: string | null) => ({
      delivery: { condition: null, spoken: [[], []] },
      reading: { opening: [], comparison: null },
      timeCheck: null,
      checks: input.materials.criteria.map((_, i) => ({
        criterion: i + 1,
        task,
        evidence: '第一步用写库和删缓存的先后说明。',
      })),
      moreIssues: false,
      edits: [
        {
          verify: '核对读请求。',
          related: [],
          quote: draftTitle,
          instruction: '补充删除缓存前已读到旧值的读请求。',
        },
      ],
    });

    // Covering all criteria alone must not make an old, unresolved finding publishable.
    const rejectedId = await requestLesson(ctx, projectId, source);
    await run(new FakeLLM({ 'lesson.audit': [{ content: '{}' }, { content: '{}' }] }));
    const [paused] = await db.select().from(jobs).where(eq(jobs.id, rejectedId));
    const title = lessonProgressSchema.parse(paused!.state).initial.output.title;
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, rejectedId));
    await run(
      new FakeLLM({
        'lesson.audit': Array.from({ length: 3 }, () => ({
          content: JSON.stringify(audit(title, null)),
        })),
      }),
    );
    const [rejected] = await db.select().from(jobs).where(eq(jobs.id, rejectedId));
    expect(rejected).toMatchObject({ status: 'failed', step: 'review_failed' });
    const progress = lessonProgressSchema.parse(rejected!.state);
    expect(progress.revisions).toHaveLength(1);
    expect(progress.revisions![0]!.draft.output).toEqual(progress.initial.output);
    expect(progress.revisions![0]!.audit).toBeUndefined();
    const covered = <T extends { output: object }>(pass: T) => ({
      ...pass,
      output: { ...pass.output, checks: audit(title, 'step-1').checks },
    });
    await db
      .update(jobs)
      .set({
        state: {
          ...rejected!.state,
          audit: covered(progress.audit!),
          revisions: progress.revisions!.map((pass) => ({
            ...pass,
            audit: covered(pass.audit ?? progress.audit!),
          })),
        },
      })
      .where(eq(jobs.id, rejectedId));
    expect(await requestLesson(ctx, projectId, source)).toBe(rejectedId);
    await run(new FakeLLM());
    const lesson = await readLesson(ctx, projectId, rejectedId);
    expect(lesson?.content.title).toBe(title);
    expect(lesson?.content.reviewNotes).toBeUndefined();
    const [published] = await db.select().from(jobs).where(eq(jobs.id, rejectedId));
    expect(published).toMatchObject({
      status: 'succeeded',
      state: { finalAudit: { output: { edits: [] } } },
    });
    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, rejectedId));
    expect(calls.filter((c) => c.purpose === 'lesson.generate')).toHaveLength(2);
  },
);

databaseTest(
  'stops a stalled audit at six minutes and resumes from a saved draft only on request',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({
        email: 'lesson-budget@example.test',
        displayName: 'Budget',
      })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const id = await requestLesson(ctx, projectId, source);
    const next = () =>
      db
        .select()
        .from(jobs)
        .where(eq(jobs.id, id))
        .then((rows) => rows[0]!);
    const models = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const budget = new AbortController();
    const resumed = new AbortController();
    const native = AbortSignal.timeout.bind(AbortSignal);
    const windows = [budget, resumed];
    const clock = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) => (ms === 360_000 ? windows.shift()!.signal : native(ms)));
    const waiting = Promise.withResolvers<void>();
    const unblock = Promise.withResolvers<void>();
    const first = createLessonHandler(async (request) => {
      if (request.purpose === 'lesson.audit') {
        waiting.resolve();
        await unblock.promise;
        request.signal?.throwIfAborted();
      }
      return models(request);
    });
    const handlers = registerJobHandlers([[lessonJobType, first]]);
    try {
      const running = runNextJob(db, 'slow', handlers);
      await Promise.race([waiting.promise, running]);
      budget.abort();
      await running;
      expect(await next()).toMatchObject({
        status: 'failed',
        attempts: 1,
        step: 'auditing',
        lastError: 'lesson_timeout',
      });
      expect(await readLesson(ctx, projectId, id)).toBeNull();
      expect(await runNextJob(db, 'no-automatic-retry', handlers)).toBe(false);
      expect(await requestLesson(ctx, projectId, source)).toBe(id);
      const resumedHandler = createLessonHandler(
        createModelAdapter(new FakeLLM({ 'lesson.plan': [], 'lesson.generate': [] }), 'fake')
          .generateStructured,
      );
      await runNextJob(
        db,
        'resume-after-timeout',
        registerJobHandlers([[lessonJobType, resumedHandler]]),
      );
      expect(windows).toHaveLength(0);
      expect(await next()).toMatchObject({
        status: 'succeeded',
        attempts: 1,
        state: {
          diagnostics: { counts: { resumes: 1 }, rounds: [{ strategy: 'initial', missing: 0 }] },
        },
      });
      expect(await readLesson(ctx, projectId, id)).not.toBeNull();
    } finally {
      unblock.resolve();
      clock.mockRestore();
    }
  },
);

databaseTest(
  'cancellation and lease loss take precedence over a concurrent lesson deadline',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'cancel-course@example.test', displayName: 'Cancel' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'backend',
    });
    const id = await requestLesson(ctx, projectId, {
      kind: 'skill',
      skillId: 'backend.cache.invalidation',
    });
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    const budget = new AbortController();
    const lease = new AbortController();
    const lost = new JobLeaseLost();
    const clock = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(budget.signal);
    try {
      const handler = createLessonHandler(async () => {
        await cancelJob(ctx, id);
        budget.abort();
        lease.abort(lost);
        throw new Error('Interrupted');
      });
      await expect(
        handler({ ctx, job: job!, signal: lease.signal, checkpoint: async () => {} }),
      ).rejects.toBe(lost);
      expect(await readLesson(ctx, projectId, id)).toBeNull();
      expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
        kind: 'job',
        status: 'cancelled',
        error: null,
      });
    } finally {
      clock.mockRestore();
    }
  },
);

databaseTest(
  'keeps the draft after a provider failure and resumes it on the learner retry',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['service', 'outsider'].map((name) => ({
          email: name + '@example.test',
          displayName: name,
        })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'backend',
    });
    const source = { kind: 'skill', skillId: 'backend.cache.invalidation' } as const;
    const run = (fake: FakeLLM) =>
      runNextJob(
        db,
        'service',
        registerJobHandlers([
          [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
        ]),
      );
    const id = await requestLesson(ctx, projectId, source);
    const unavailable = { fail: true, errorType: 'connection.ECONNRESET' };
    await run(new FakeLLM({ 'lesson.audit': [unavailable] }));
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, id));
    await run(
      new FakeLLM({ 'lesson.plan': [], 'lesson.generate': [], 'lesson.audit': [unavailable] }),
    );
    const [failed] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(failed).toMatchObject({
      status: 'failed',
      step: 'auditing',
      lastError: 'lesson_provider_error',
    });
    expect(await lessonWorkspace(ctx, projectId, id)).toMatchObject({
      kind: 'job',
      status: 'failed',
      error: 'lesson_provider_error',
      generation: { status: 'failed', step: 'auditing', hasPlan: true, revisions: 0 },
    });
    expect(await lessonWorkspace({ db, ...other! }, projectId, id)).toBeNull();
    const audits = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, id));
    expect(
      audits
        .filter((row) => row.purpose === 'lesson.audit')
        .map(({ status, errorCode, providerStatus, providerErrorType }) => ({
          status,
          errorCode,
          providerStatus,
          providerErrorType,
        })),
    ).toEqual(
      Array.from({ length: 2 }, () => ({
        status: 'failed',
        errorCode: 'provider_error',
        providerStatus: null,
        providerErrorType: 'connection.ECONNRESET',
      })),
    );
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    await run(new FakeLLM({ 'lesson.plan': [], 'lesson.generate': [] }));
    expect(await readLesson(ctx, projectId, id)).not.toBeNull();
    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, id));
    expect(calls.filter((c) => c.purpose === 'lesson.generate')).toHaveLength(1);
    expect(calls.filter((c) => c.purpose === 'lesson.plan')).toHaveLength(1);
  },
);

databaseTest(
  'keeps a requested lesson valid when another preparation section becomes ready',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'progressive-lessons@example.test', displayName: 'Progressive lessons' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const projectId = randomUUID();
    const task = {
      title: '核对设备清单',
      exercise: '领用单和实物的编号不一致，应先核对什么？',
      criteria: ['说明首先核对的记录', '说明如何记录差异'],
      catalogSkill: null,
      readyCall: { invocationId: randomUUID(), attempt: 1, promptRef: 'planner.sections@1#test' },
    };
    const group = {
      title: '设备登记',
      duties: ['记录设备'],
      jdQuote: null,
      resumeQuote: null,
      priority: 'core',
      status: 'pending',
      requested: false,
    } as const;
    const snapshot = {
      bank: null,
      promptRef: 'planner.sections@1#test',
      model: 'fake',
      sections: {
        generationId: randomUUID(),
        items: [
          { ...group, status: 'ready' },
          { ...group, title: '设备移交' },
        ],
        audit: 'pending',
        uncertain: [],
      },
      plan: {
        title: '运维工程师面试',
        roleName: '运维工程师',
        summary: '核对记录并处理异常。',
        bank: null,
        resumeExcerpt: null,
        jdExcerpt: null,
        areas: [
          { title: '设备登记', topics: [task] },
          { title: '设备移交', topics: [] as (typeof task)[] },
        ],
      },
    };
    await db.insert(projects).values({
      id: projectId,
      ownerId: ctx.ownerId,
      title: snapshot.plan.title,
      roleId: 'open',
      roleConfigVersion: 'pending',
      intakeGoal: snapshot.plan.title,
      intakeSnapshot: snapshot,
    });
    const source = { kind: 'skill', skillId: 'open.practice1.topic1' } as const;
    const id = await requestLesson(ctx, projectId, source);
    snapshot.plan.areas[1]!.topics.push({
      ...task,
      title: '约定移交时间',
      exercise: '约定交接时发现接收人不在，如何安排重新交接？',
    });
    await db.update(projects).set({ intakeSnapshot: snapshot }).where(eq(projects.id, projectId));

    const fake = new FakeLLM();
    await runNextJob(
      db,
      'lesson',
      registerJobHandlers([
        [lessonJobType, createLessonHandler(createModelAdapter(fake, 'fake').generateStructured)],
      ]),
    );
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(job?.status).toBe('succeeded');
    expect((await readLesson(ctx, projectId, id))?.content.target?.exercise).toBe(task.exercise);
    expect(await requestLesson(ctx, projectId, source)).toBe(id);
    expect(
      JSON.stringify((await resolveLesson(ctx, projectId, source)).input.materials),
    ).not.toContain(task.readyCall.invocationId);
  },
);

databaseTest(
  'teaches a versioned public-bank task using the owned route snapshot',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'public-lesson@example.test', displayName: 'public-lesson' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '数据分析练习',
      roleId: 'backend',
    });
    const card = {
      id: 'data.metric-window',
      version: 2,
      family: 'data',
      title: '事件去重',
      terms: ['重复事件', '窗口', '去重'],
      foundation: '事件重试时如何得到唯一用户数？',
      experience: '你当时按哪些字段区分重复事件？',
      extension: '如果同一用户第二天再次上报，原先的规则还适用吗？',
      scenario: '按天统计登录人数时，如何处理重复事件？',
      task: 'A 同一天登录两次，B 登录一次。手推去重后的登录用户数。',
      knowledge: '人数只需要统计一次同一口径内的同一用户。',
      criteria: ['明确观察窗口', '按用户而不是事件去重'],
      branches: [
        { when: '答事件总数', ask: '同一个人的两次事件应该算几位用户？' },
        { when: '忽略窗口', ask: '相同用户在不同日期出现如何统计？' },
      ],
      pitfall: '事件数和独立用户数是两个指标。',
      sourceUrl: 'https://example.test/count',
      sourceTitle: '统计口径',
      sourceVersion: '2026',
      license: 'project-original',
    };
    const route = {
      title: card.title,
      exercise: card.task,
      criteria: card.criteria,
      catalogSkill: null,
    };
    await db
      .update(projects)
      .set({
        intakeSnapshot: {
          plan: {
            title: '数据分析练习',
            roleName: '数据分析',
            summary: '学习在线业务指标。',
            bank: null,
            resumeExcerpt: null,
            jdExcerpt: null,
            areas: [
              { title: '指标', topics: [{ ...route, format: 'task', publicCard: card }] },
              { title: '基础', topics: [route] },
            ],
          },
          bank: null,
          model: 'fake',
          promptRef: 'planner.intake@1#fake',
        },
      })
      .where(eq(projects.id, projectId));
    const source = { kind: 'skill', skillId: 'open.practice1.topic1' } as const;
    const pinned = await resolveLesson(ctx, projectId, source);
    const basis = {
      format: 'task',
      knowledge: card.knowledge,
      pitfall: card.pitfall,
      reference: {
        id: card.id,
        version: card.version,
        title: card.sourceTitle,
        url: card.sourceUrl,
        sourceVersion: card.sourceVersion,
      },
    };
    expect(pinned.input.materials.teachingBasis).toEqual(basis);
    expect(
      (await resolveLesson(ctx, projectId, { ...source, skillId: 'open.practice2.topic1' })).input
        .materials.teachingBasis,
    ).toBeUndefined();
    const id = await requestLesson(ctx, projectId, source);
    await runNextJob(
      db,
      'public-lesson',
      registerJobHandlers([
        [
          lessonJobType,
          createLessonHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
        ],
      ]),
    );
    expect(await readLesson(ctx, projectId, id)).toMatchObject({
      content: { teachingBasis: basis, target: { exercise: card.task } },
    });
    const calls = await db.select().from(llmCalls).where(eq(llmCalls.relatedId, id));
    expect(
      calls.filter((call) => call.promptRef.startsWith('tutor.lesson.continuation.public-bank@')),
    ).toHaveLength(1);
  },
);

databaseTest(
  'invalidates the policy even with identical lesson materials before reusing a checkpoint',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'policy@example.test', displayName: 'Policy' })
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '练习',
      roleId: 'ai_app',
    });
    const id = await requestLesson(ctx, projectId, {
      kind: 'skill',
      skillId: 'ai_app.rag.retrieval',
    });
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(job!.payload.sourceHash).toBeTruthy();
    await db
      .update(jobs)
      .set({ payload: { ...job!.payload, basis: '0'.repeat(64) } })
      .where(eq(jobs.id, id));
    const model = vi.fn(async () => {
      throw Error('Must not call the model');
    });
    await runNextJob(
      db,
      'changed',
      registerJobHandlers([[lessonJobType, createLessonHandler(model)]]),
    );
    expect(model).not.toHaveBeenCalled();
    const [rejected] = await db.select().from(jobs).where(eq(jobs.id, id));
    expect(rejected).toMatchObject({ status: 'failed', lastError: 'lesson_inputs_changed' });
    expect(await readLesson(ctx, projectId, id)).toBeNull();
  },
);

databaseTest(
  'stores independent expectations separately and leaves the full audit in charge',
  async ({ db }) => {
    const env = await import('../env');
    const config = env.getEnv();
    const stub = vi
      .spyOn(env, 'getEnv')
      .mockReturnValue({ ...config, LESSON_INDEPENDENT_CHECK: 'true' });
    try {
      const [owner] = await db
        .insert(users)
        .values({ email: 'independent@example.test', displayName: '独立核对' })
        .returning({ ownerId: users.id });
      const ctx = { db, ...owner! };
      const { id: projectId } = await createProject(ctx, randomUUID(), {
        title: '练习',
        roleId: 'ai_app',
      });
      const id = await requestLesson(ctx, projectId, {
        kind: 'skill',
        skillId: 'ai_app.rag.retrieval',
      });
      await runNextJob(
        db,
        'independent',
        registerJobHandlers([
          [
            lessonJobType,
            createLessonHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
          ],
        ]),
      );
      const [saved] = await db.select().from(jobs).where(eq(jobs.id, id));
      expect(saved?.status).toBe('succeeded');
      const state = lessonProgressSchema.parse(saved!.state);
      expect(state.reference?.call.promptRef).toContain('tutor.lesson.independent@');
      expect(state.audit?.call.promptRef).toContain('.independent@');
      expect(state.reference?.call.invocationId).not.toBe(state.audit?.call.invocationId);
    } finally {
      stub.mockRestore();
    }
  },
);
