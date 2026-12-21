import { eq } from 'drizzle-orm';
import { jobs } from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { createInterviewHandler } from './interview-job';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { users } from '../db/schema';
import {
  finishInterview,
  submitInterviewAnswer,
  interviewJobType,
  startInterview,
} from './interviews';
import { createProject } from './projects';
import { saveProjectDocument } from './project-documents';
import { projectListContext, projectNextStep } from './project-next-step';

databaseTest('summarizes each project for its owner only', async ({ db }) => {
  const [owner, visitor] = await db
    .insert(users)
    .values(['list', 'visitor'].map((n) => ({ displayName: n, email: n + '@example.test' })))
    .returning({ ownerId: users.id });
  const ctx = { db, ...owner! },
    other = { db, ...visitor! };
  const { id: busy } = await createProject(ctx, randomUUID(), {
    title: '进行中',
    roleId: 'backend',
  });
  const { id: fresh } = await createProject(ctx, randomUUID(), {
    title: '新项目',
    roleId: 'backend',
  });
  await saveProjectDocument(ctx, busy, 'resume', randomUUID(), { mode: 'text', text: '合成简历' });
  const interviewId = randomUUID();
  await startInterview(ctx, busy, interviewId);
  const context = await projectListContext(ctx, [busy, fresh]);
  expect(context.get(busy)).toMatchObject({
    step: { kind: 'continue_interview', interviewId, retake: false },
    latest: { retake: false, state: 'active', startedAt: expect.any(Date) },
    pending: 0,
  });
  expect(context.get(fresh)).toEqual({
    step: { kind: 'start_interview' },
    latest: null,
    pending: 0,
  });
  // Another account sees none of these records, even with the project id.
  expect((await projectListContext(other, [busy])).get(busy)).toEqual({
    step: { kind: 'start_interview' },
    latest: null,
    pending: 0,
  });
  expect((await projectListContext(ctx, [])).size).toBe(0);
});

databaseTest('returns to a queued review after a manual finish', async ({ db }) => {
  const [owner] = await db
    .insert(users)
    .values({ displayName: 'Review', email: 'early@example.test' })
    .returning({ ownerId: users.id });
  const ctx = { db, ...owner! };
  const { id } = await createProject(ctx, randomUUID(), { roleId: 'backend', title: '提前结束' });
  const interviewId = randomUUID();
  await startInterview(ctx, id, interviewId);
  await runNextJob(
    db,
    'test-o2',
    registerJobHandlers([
      [
        interviewJobType,
        createInterviewHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
      ],
    ]),
  );
  await submitInterviewAnswer(ctx, id, interviewId, 1, '测试回答。');
  await finishInterview(ctx, id, interviewId);
  const next = async () => (await projectListContext(ctx, [id])).get(id);
  expect(await next()).toMatchObject({
    step: { kind: 'session_task', state: 'reviewing', interviewId },
    latest: { state: 'reviewing' },
  });
  await db.update(jobs).set({ status: 'failed' }).where(eq(jobs.type, 'review.generate'));
  expect(await next()).toMatchObject({
    step: { kind: 'session_task', state: 'review_failed' },
    latest: { state: 'review_failed' },
  });
});

const session = {
  id: 'session',
  session: null,
  projectId: 'project',
  projectTitle: '缓存',
  source: 'mock',
  status: 'completed',
  startedAt: new Date(100),
  endedAt: new Date(300),
  focus: null,
  earlierRoute: false,
  guidedPractice: false,
  assistedPractice: false,
  reviewStatus: null,
  transcriptionStatus: null,
  emptyTranscription: false,
  reviewId: 'report',
} as const;
const course = {
  id: 'lesson',
  title: '缓存重试',
  skillId: 'skill',
  source: { kind: 'skill', skillId: 'skill' },
  createdAt: new Date(150),
  progressAt: null,
  position: null,
  openingPosition: null,
  completedAt: new Date(200),
  questions: 0,
  attempts: 0,
} as const;
it('uses the latest submission, including a session resumed after a lesson', () => {
  expect(projectNextStep([session], [course]).kind).toBe('view_review');
  const later = { ...course, completedAt: new Date(400) };
  expect(projectNextStep([session], [later]).kind).toBe('practice_lesson');
  expect(projectNextStep([{ ...session, reviewStatus: 'failed' }], [later]).kind).toBe(
    'practice_lesson',
  );
});
it('never revives an older report after assisted practice', () => {
  const newer = {
    ...session,
    id: 'later',
    startedAt: new Date(400),
    endedAt: new Date(500),
    reviewId: null,
    assistedPractice: true,
  };
  expect(projectNextStep([newer, session], [course]).kind).toBe('start_interview');
});
