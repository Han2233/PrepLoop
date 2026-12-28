import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import type { SessionOptions } from '../../lib/interview-session';
import { ModelCallError } from '../ai/types';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import type { AppDatabase } from '../db/client';
import { insertInterview, readInterview } from '../db/repositories/interviews';
import { jobs, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { advanceInterview, createInterviewState } from '../domain/interview-state';
import { publicCards } from '../domain/public-bank';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { interviewMainCriteria } from '../pipelines/interview-step';
import { createInterviewHandler } from './interview-job';
import { createPreviewHandler, previewJobType, queuePreview } from './interview-preview';
import {
  finishInterview,
  interviewJobType,
  interviewView,
  retryInterview,
  skipInterviewQuestion,
  submitInterviewAnswer,
} from './interviews';
import { readProjectRole } from './project-role';
import { createProject } from './projects';

async function fixture(db: AppDatabase) {
  const [user] = await db
    .insert(users)
    .values({ email: 'preview-owner@example.test', displayName: 'Preview owner' })
    .returning();
  const ctx = { db, ownerId: user!.id };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '模拟面试',
    roleId: 'backend',
  });
  const role = await readProjectRole(ctx, projectId);
  const skillId = role.criteria.find((c) => !c.deprecated)!.skillId;
  const call = { invocationId: randomUUID(), attempt: 1, promptRef: 'fake' };
  const question = '你会怎么核实这次操作的结果？';
  const publishedAt = new Date().toISOString();
  const state = createInterviewState(
    role,
    [
      { focus: '项目参与', skillIds: [], angle: 'experience' },
      { focus: '核实操作结果', skillIds: [skillId], angle: 'diagnosis' },
    ],
    0,
  );
  const session: SessionOptions = { round: 'combined', minutes: 30 };
  const initial = advanceInterview(advanceInterview({ ...state, session }, { type: 'start' }), {
    type: 'present_main',
    draft: {
      question: '项目中你主要负责哪一步？',
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
    },
    call,
  });
  initial.turns[0]!.publishedAt = publishedAt;
  initial.turns[0]!.presentedAt = publishedAt;
  const [criterion] = interviewMainCriteria(role, { ...initial, mainIndex: 1 });
  const reply = {
    question,
    basis: null,
    questionTemplateId: null,
    targetCriterionIds: criterion ? [criterion.criterionId] : [],
  };
  const transport = new FakeLLM({
    'interview.question': Array.from({ length: 12 }, () => ({ content: JSON.stringify(reply) })),
  });
  const calls = vi.spyOn(transport, 'complete');
  const { generateStructured } = createModelAdapter(transport, 'fake');
  async function start(options: SessionOptions = session, recovery?: 'valid' | 'missing') {
    const interviewId = randomUUID();
    const state = structuredClone(initial);
    if (recovery) {
      state.plan[1]!.practice = {
        approach: 'apply',
        recentQuestions: [],
        format: 'foundation',
        publicCard: publicCards.find((card) => card.id === 'software.compound-index'),
      };
      if (recovery === 'missing') state.plan[1]!.skillIds = [];
    }
    const row = await insertInterview(ctx, {
      id: interviewId,
      projectId,
      state: { ...state, session: options },
    });
    await queuePreview(ctx, row!);
    return interviewId;
  }
  return {
    ctx,
    projectId,
    start,
    question,
    reply,
    role,
    skillId,
    calls,
    row: (id: string) => readInterview(ctx, projectId, id),
    view: (id: string) => interviewView(ctx, projectId, id),
    preview: (generate = generateStructured) =>
      runNextJob(
        db,
        'preview-test',
        registerJobHandlers([[previewJobType, createPreviewHandler(generate)]]),
      ),
    foreground: (generate = generateStructured) =>
      runNextJob(
        db,
        'foreground-test',
        registerJobHandlers([[interviewJobType, createInterviewHandler(generate)]]),
      ),
  };
}

databaseTest(
  'prepared questions stay private, preserve review scope, and are used only on a valid switch',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    await f.preview();
    expect((await f.row(id))?.state.turns).toHaveLength(1);
    expect(f.calls).toHaveBeenCalledTimes(1);
    expect(f.reply.targetCriterionIds).toHaveLength(1);
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, '我负责记录会议纪要。');
    await f.foreground();
    expect((await f.row(id))?.state.turns[1]).toMatchObject({
      question: f.question,
      prepared: true,
      reviewScope: f.reply.targetCriterionIds,
    });
    expect(f.calls).toHaveBeenCalledTimes(1);

    const corrected = await f.start();
    await f.preview();
    await submitInterviewAnswer(
      f.ctx,
      f.projectId,
      corrected,
      1,
      '那一部分其实是同事负责，我在旁边听。',
    );
    await f.foreground();
    expect((await f.row(corrected))?.state.status).toBe('asking');
    await f.foreground();
    expect((await f.row(corrected))?.state.turns[1]).toMatchObject({ question: f.question });
    expect((await f.row(corrected))?.state.turns[1]?.prepared).toBeUndefined();
    expect(f.calls).toHaveBeenCalledTimes(3);
    const diagnostic = (await db.select().from(jobs)).find(
      (j) => j.payload.interviewId === corrected && j.state.preview === 'exchange_changed',
    );
    expect(diagnostic?.state).toMatchObject({
      preview: 'exchange_changed',
      queueMs: expect.any(Number),
    });
    expect(JSON.stringify(diagnostic?.state)).not.toContain('同事负责');
  },
);

databaseTest(
  'unstarted preview jobs expire after submit, skip or finish and are omitted for HR and five-minute sessions',
  async ({ db }) => {
    const f = await fixture(db);
    const submit = await f.start();
    await submitInterviewAnswer(f.ctx, f.projectId, submit, 1, '我负责会议纪要。');
    const skip = await f.start();
    await skipInterviewQuestion(f.ctx, f.projectId, skip, 1);
    const finish = await f.start();
    await finishInterview(f.ctx, f.projectId, finish);
    await f.start({ round: 'hr', minutes: 30 });
    await f.start({ round: 'combined', minutes: 5 });
    await f.start({ round: 'project_deep_dive', minutes: 30 });
    for (let i = 0; i < 3; i++) expect(await f.preview()).toBe(true);
    expect(await f.preview()).toBe(false);
    expect(f.calls).not.toHaveBeenCalled();
    expect(
      (await db.select().from(jobs)).filter((job) => job.type === previewJobType),
    ).toMatchObject(Array.from({ length: 3 }, () => ({ status: 'succeeded', step: 'unused' })));
  },
);

databaseTest(
  'a failed foreground generation can be retried without losing the submitted answer',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    const submitted = '我负责记录会议纪要。';
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, submitted);
    await f.foreground();
    const failing = createModelAdapter(
      new FakeLLM({
        'interview.question': [{ fail: true }, { fail: true }],
      }),
      'fake',
    ).generateStructured;
    await f.foreground(failing);
    const failed = await f.view(id);
    expect(failed).toMatchObject({ failed: true, turns: [{ answer: submitted }] });
    await retryInterview(f.ctx, f.projectId, id, failed!.version);
    const retried = (await db.select().from(jobs)).find((job) => job.id === failed!.jobId);
    expect(retried?.state.freshBudget).toBe(true);
    await f.foreground();
    expect(await f.view(id)).toMatchObject({
      failed: false,
      turns: [{ answer: submitted }, { question: f.question, answer: null }],
    });
  },
);

databaseTest(
  'a preview in flight cannot publish a saved draft after the candidate skips',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const fake = new FakeLLM({
      'interview.question': [{ content: JSON.stringify(f.reply) }],
    });
    const complete = fake.complete.bind(fake);
    vi.spyOn(fake, 'complete').mockImplementation(async (request, signal) => {
      entered.resolve();
      await release.promise;
      return complete(request, signal);
    });
    const pending = f.preview(createModelAdapter(fake, 'fake').generateStructured);
    await Promise.race([
      entered.promise,
      pending.then(() => {
        throw new Error('Preview finished before the model call.');
      }),
    ]);
    try {
      await skipInterviewQuestion(f.ctx, f.projectId, id, 1);
    } finally {
      release.resolve();
    }
    await pending;
    expect((await f.row(id))?.state.turns).toMatchObject([{ skipped: true }]);
    expect((await db.select().from(jobs)).find((job) => job.type === previewJobType)).toMatchObject(
      { status: 'succeeded', step: 'unused', state: {} },
    );
  },
);

databaseTest(
  'classifies bad preview drafts without serving a recovery or copying invalid text',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    const wrong = {
      content: JSON.stringify({
        ...f.reply,
        question: '你在简历里提到敏感内容？',
        targetCriterionIds: ['unknown'],
      }),
    };
    const fake = new FakeLLM({ 'interview.question': [wrong, wrong] });
    await f.preview(createModelAdapter(fake, 'fake').generateStructured);
    const diagnostic = (await db.select().from(jobs)).find((j) => j.type === previewJobType);
    expect(diagnostic).toMatchObject({
      status: 'failed',
      lastError: 'interview_invalid_schema',
      state: {
        issues: expect.arrayContaining(['targetCriterionIds']),
        queueMs: expect.any(Number),
      },
    });
    expect(JSON.stringify(diagnostic?.state)).not.toContain('敏感内容');
    expect((await f.row(id))?.state.turns).toHaveLength(1);
  },
);

databaseTest(
  'uses an independent preview in a fifteen-minute professional session',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start({ round: 'professional', minutes: 15 });
    expect(await f.preview()).toBe(true);
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, '我是会议纪要的记录人。');
    await f.foreground();
    expect((await f.row(id))?.state.turns[1]).toMatchObject({
      question: f.question,
      prepared: true,
    });
    expect(f.calls).toHaveBeenCalledTimes(1);
  },
);

databaseTest(
  'retries an overdue next question once without replaying the answer or decision',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    const answer = '我负责会议纪要。';
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, answer);
    await f.foreground();
    const timeouts = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    try {
      await f.foreground(async () => {
        throw new ModelCallError('cancelled');
      });
    } finally {
      timeouts.mockRestore();
    }
    const job = (await db.select().from(jobs)).find(
      (j) => j.status === 'queued' && j.type === interviewJobType,
    );
    expect(job?.state).toMatchObject({ freshBudget: true, timeoutRetry: true });
    await db
      .update(jobs)
      .set({ runAfter: sql`now() - interval '1 second'` })
      .where(eq(jobs.id, job!.id));
    await f.foreground();
    expect((await f.row(id))?.state.turns).toMatchObject([
      { answer, decision: { applied: 'next_question' } },
      { question: f.question, answer: null },
    ]);
  },
);

databaseTest('reuses a checked preview finishing just after a direct switch', async ({ db }) => {
  const f = await fixture(db);
  const id = await f.start();
  const entered = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const fake = new FakeLLM({
    'interview.question': [{ content: JSON.stringify(f.reply) }],
  });
  const complete = fake.complete.bind(fake);
  vi.spyOn(fake, 'complete').mockImplementation(async (request, signal) => {
    entered.resolve();
    await ready.promise;
    return complete(request, signal);
  });
  const pending = f.preview(createModelAdapter(fake, 'fake').generateStructured);
  await Promise.race([
    entered.promise,
    pending.then(() => {
      throw new Error('Preview finished before the model call.');
    }),
  ]);
  try {
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, '我负责登记会议纪要。');
    await f.foreground();
    expect((await f.row(id))?.state.status).toBe('asking');
    const inFlight = f.foreground();
    await delay(850);
    ready.resolve();
    await Promise.all([pending, inFlight]);
    expect((await f.row(id))?.state.turns[1]).toMatchObject({
      question: f.question,
      prepared: true,
    });
    expect(f.calls).not.toHaveBeenCalled();
  } finally {
    ready.resolve();
    await pending;
  }
});

databaseTest(
  'keeps applicable review criteria for a recovered question without binding other skills',
  async ({ db }) => {
    const f = await fixture(db);
    for (const mode of ['valid', 'missing'] as const) {
      const id = await f.start({ round: 'professional', minutes: 30 }, mode);
      await submitInterviewAnswer(f.ctx, f.projectId, id, 1, '我负责整理纪要。');
      await f.foreground();
      const timeouts = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
      try {
        await f.foreground(async () => {
          throw new ModelCallError('cancelled');
        });
      } finally {
        timeouts.mockRestore();
      }
      const own = f.role.criteria
        .filter((c) => c.skillId === f.skillId && !c.deprecated)
        .map((c) => c.criterionId);
      expect(own.length).toBeGreaterThan(0);
      expect((await f.row(id))?.state.turns[1]).toMatchObject({
        recovery: 'wait_timeout',
        targetCriterionIds: [],
        reviewScope: mode === 'valid' ? own : [],
      });
    }
  },
);

databaseTest(
  'regenerates an old prepared question whose material has no stored verification',
  async ({ db }) => {
    const f = await fixture(db);
    const id = await f.start();
    await f.preview();
    const [job] = await db.select().from(jobs).where(eq(jobs.type, previewJobType));
    expect(job?.state.materialCheck).toBeUndefined();
    const unverified = {
      ...job!.state,
      draft: {
        ...f.reply,
        question: '看这份材料，哪条记录可以证明操作成功？',
        material: '操作日志 A 显示请求成功。操作日志 B 记录请求失败。',
      },
    };
    await db.update(jobs).set({ state: unverified }).where(eq(jobs.id, job!.id));
    await submitInterviewAnswer(f.ctx, f.projectId, id, 1, '我负责整理会议纪要。');
    await f.foreground();
    expect((await f.row(id))?.state.turns).toHaveLength(1);
    await f.foreground();
    expect((await f.row(id))?.state.turns[1]).toMatchObject({ question: f.question });
    expect((await f.row(id))?.state.turns[1]?.material).toBeUndefined();
    expect((await f.row(id))?.state.turns[1]?.prepared).toBeUndefined();
  },
);
