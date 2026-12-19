import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { latestReportId, readInterview } from '../db/repositories/interviews';
import { interviews, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { reviewActionItems } from './action-plans';
import { createInterviewHandler } from './interview-job';
import { interviewJobType, startInterview, submitInterviewAnswer } from './interviews';
import { uploadRecording } from './media';
import { saveProjectDocument } from './project-documents';
import { beginIntake, createIntakeHandler, intakeJobType } from './project-intake';
import { readProjectRole } from './project-role';
import { answerComparison, startRetake } from './retakes';
import { reviewDetail } from './review-detail';
import { createReviewHandler } from './review-job';
import { reviewJobType } from './reviews';

databaseTest(
  'an interview, its review and its retake keep their original route after a JD update',
  async ({ db }) => {
    const [owner, unrelated] = await db
      .insert(users)
      .values(
        ['historical-route', 'unrelated'].map((name) => ({
          displayName: name,
          email: name + '@example.test',
        })),
      )
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const projectId = randomUUID();
    const interviewId = randomUUID();
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const planning = registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]);
    const interviewAndReview = registerJobHandlers([
      [interviewJobType, createInterviewHandler(generate)],
      [reviewJobType, createReviewHandler(generate)],
    ]);
    const plan = () => runNextJob(db, 'planning', planning);
    const step = () => runNextJob(db, 'interview-and-review', interviewAndReview);
    await beginIntake(ctx, projectId, { goal: '后端开发' });
    await plan();

    const original = await readProjectRole(ctx, projectId);
    await startInterview(ctx, projectId, interviewId, { quick: true });
    const jdId = randomUUID();
    await saveProjectDocument(
      ctx,
      projectId,
      'job_description',
      jdId,
      { mode: 'text', text: '采购专员，负责比较供应商报价与采购风险。' },
      new MemoryFileStorage(),
    );
    expect(await plan()).toBe(true);

    const refreshed = await readProjectRole(ctx, projectId);
    expect(refreshed.roleId).toBe('open');
    expect(refreshed.version).not.toBe(original.version);
    await expect(
      readProjectRole({ ...ctx, ownerId: unrelated!.id }, projectId, original.version),
    ).rejects.toMatchObject({ code: 'project_not_found' });

    await step();
    const interview = await readInterview(ctx, projectId, interviewId);
    expect(interview).toMatchObject({ jdId: null, state: { roleVersion: original.version } });
    const question = interview?.state.turns[0]?.question;
    expect(question).toBeTruthy();
    await submitInterviewAnswer(ctx, projectId, interviewId, 1, '我先核对已有记录，再处理失败。');
    await step();
    const reviewId = (await latestReportId(ctx, projectId, interviewId))!;
    expect(reviewId).toBeTruthy();
    const report = (await reviewDetail(ctx, projectId, reviewId))!;
    expect(report.roleVersion).toBe(original.version);

    // Before the ranking job finishes, even its fallback order must use the original route.
    const topics = original.skills
      .filter((a) => a.areaId.startsWith('practice'))
      .flatMap((a) => a.topics);
    const findings = topics.map((t) => ({
      id: randomUUID(),
      skillId: t.skillId,
      skill: t.title,
      claim: '说明依据',
      verdict: 'keep' as const,
      issueType: 'knowledge_gap' as const,
      criterion: null,
      reason: null,
      evidence: [],
      sources: [],
      action: { type: 'learn' as const, instruction: '说明依据' },
    }));
    expect(findings).toHaveLength(2);
    const actions = await reviewActionItems(ctx, projectId, reviewId, [
      { ...report.questions[0]!, findings: [...findings].reverse() },
    ]);
    expect(actions.items.map((item) => item.findingIds[0])).toEqual(findings.map((f) => f.id));

    const retakeId = randomUUID();
    const questionId = report.questions[0]!.id;
    await startRetake(ctx, projectId, reviewId, questionId, retakeId);
    await startRetake(ctx, projectId, reviewId, questionId, retakeId);
    expect(await readInterview(ctx, projectId, retakeId)).toMatchObject({
      jdId: null,
      state: {
        roleVersion: original.version,
        rubricVersion: original.rubricVersion,
        turns: [{ question }],
      },
    });
    await submitInterviewAnswer(ctx, projectId, retakeId, 1, '我会先检查记录和当前状态。');
    await step();
    const retakeReviewId = (await latestReportId(ctx, projectId, retakeId))!;
    expect(retakeReviewId).toBeTruthy();
    const retake = (await reviewDetail(ctx, projectId, retakeReviewId))!;
    expect(retake.roleVersion).toBe(original.version);
    expect(await answerComparison(ctx, projectId, retake.questions[0]!.id)).toBeTruthy();

    const newInterviewId = randomUUID();
    await startInterview(ctx, projectId, newInterviewId, { quick: true });
    expect(await readInterview(ctx, projectId, newInterviewId)).toMatchObject({
      jdId,
      state: { roleId: 'open', roleVersion: refreshed.version },
    });
  },
);

databaseTest(
  'a route update defers new recordings but preserves upload retries',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ displayName: 'test', email: 'recording-route@example.test' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const projectId = randomUUID();
    const firstId = randomUUID();
    const secondId = randomUUID();
    const storage = new MemoryFileStorage();
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const planning = registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]);
    const plan = () => runNextJob(db, 'planning', planning);
    const upload = (interviewId: string) =>
      uploadRecording(
        ctx,
        {
          projectId,
          interviewId,
          consentConfirmed: true,
          contentType: 'audio/wav',
          contentLength: null,
          body: new Blob([Buffer.from('RIFF0000WAVEtest')]).stream(),
        },
        storage,
      );
    await beginIntake(ctx, projectId, { goal: '后端开发' });
    await plan();
    const first = await upload(firstId);
    const jdId = randomUUID();
    await saveProjectDocument(
      ctx,
      projectId,
      'job_description',
      jdId,
      { mode: 'text', text: '采购专员，负责比较供应商报价与采购风险。' },
      storage,
    );
    await expect(upload(secondId)).rejects.toMatchObject({ code: 'conflict' });
    expect(await upload(firstId)).toEqual(first);
    expect(await plan()).toBe(true);
    expect(await upload(secondId)).toBeTruthy();
    const [recorded] = await db
      .select()
      .from(interviews)
      .where(
        and(
          eq(interviews.id, secondId),
          eq(interviews.ownerId, ctx.ownerId),
          eq(interviews.projectId, projectId),
        ),
      );
    expect(recorded).toMatchObject({
      jdId,
      source: 'upload',
      state: { roleId: 'open' },
    });
  },
);
