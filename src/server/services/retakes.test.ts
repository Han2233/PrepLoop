import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { latestReportId, readInterview } from '../db/repositories/interviews';
import { qaItems, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createInterviewHandler } from './interview-job';
import { interviewJobType, startInterview, submitInterviewAnswer } from './interviews';
import { createProject } from './projects';
import { startRetake } from './retakes';
import { createReviewHandler } from './review-job';
import { reviewJobType } from './reviews';
import { saveInterviewSettings } from './account';

databaseTest(
  'startRetake supports devilMode with maxFollowUps=2, grilling pressure, and follow-up flow while keeping owner isolation',
  async ({ db }) => {
    const [owner, otherUser] = await db
      .insert(users)
      .values([
        { email: 'retake-owner@example.test', displayName: 'Retake Owner' },
        { email: 'retake-other@example.test', displayName: 'Retake Other' },
      ])
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const other = { db, ownerId: otherUser!.id };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '后端复测练习',
      roleId: 'backend',
    });
    await saveInterviewSettings(ctx, { mainQuestionCount: 1, maxFollowUps: 0 });
    const mockId = randomUUID();
    await startInterview(ctx, projectId, mockId);
    const generate = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const handlers = registerJobHandlers([
      [interviewJobType, createInterviewHandler(generate)],
      [reviewJobType, createReviewHandler(generate)],
    ]);
    await runNextJob(db, 'test-worker', handlers);
    await submitInterviewAnswer(
      ctx,
      projectId,
      mockId,
      1,
      '我会用唯一请求号和数据库唯一约束保证幂等。',
    );
    await runNextJob(db, 'test-worker', handlers);
    const reportId = await latestReportId(ctx, projectId, mockId);
    expect(reportId).toBeTruthy();
    const [qa] = await db.select().from(qaItems);
    expect(qa).toBeDefined();

    // Cross-user isolation
    await expect(
      startRetake(other, projectId, reportId!, qa!.id, randomUUID(), { devilMode: true }),
    ).rejects.toMatchObject({ code: 'not_found' });

    // Standard retake still defaults to maxFollowUps=0 and finishes immediately on submit
    const standardRetakeId = randomUUID();
    await startRetake(ctx, projectId, reportId!, qa!.id, standardRetakeId);
    const standardRow = await readInterview(ctx, projectId, standardRetakeId);
    expect(standardRow?.state.maxFollowUps).toBe(0);
    expect(standardRow?.state.pressure).toBeUndefined();
    expect(standardRow?.state.retake?.devilMode).toBeUndefined();
    await submitInterviewAnswer(
      ctx,
      projectId,
      standardRetakeId,
      1,
      '补充说明唯一键冲突后的重试处理。',
    );
    expect((await readInterview(ctx, projectId, standardRetakeId))?.status).toBe('completed');

    // Devil mode retake enables maxFollowUps=2 and grilling pressure, entering deciding on submit
    const devilRetakeId = randomUUID();
    await startRetake(ctx, projectId, reportId!, qa!.id, devilRetakeId, { devilMode: true });
    const devilRow = await readInterview(ctx, projectId, devilRetakeId);
    expect(devilRow?.state.maxFollowUps).toBe(2);
    expect(devilRow?.state.pressure).toBe('grilling');
    expect(devilRow?.state.retake?.devilMode).toBe(true);
    await submitInterviewAnswer(
      ctx,
      projectId,
      devilRetakeId,
      1,
      '我会结合唯一约束和状态机处理重复回调。',
    );
    const afterSubmit = await readInterview(ctx, projectId, devilRetakeId);
    expect(afterSubmit?.status).toBe('deciding');
    expect(afterSubmit?.endedAt).toBeNull();
  },
);
