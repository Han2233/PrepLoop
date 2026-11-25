import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { users } from '../db/schema';
import { startInterview } from './interviews';
import { createProject } from './projects';
import { saveProjectDocument } from './project-documents';
import { projectListContext } from './project-next-step';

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
