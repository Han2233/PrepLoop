import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { databaseTest } from '../db/testing/database-test';
import { users, jobs } from '../db/schema';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { readProject } from '../db/repositories/projects';
import { readInterview } from '../db/repositories/interviews';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { beginIntake, createIntakeHandler, intakeJobType, retryIntake } from './project-intake';
import { readProjectRole } from './project-role';
import { saveProjectDocument } from './project-documents';
import { startInterview } from './interviews';
import { createLessonHandler } from './lesson-job';
import { requestLesson, lessonJobType, readLesson } from './lessons';

function intake(llm = new FakeLLM()) {
  return registerJobHandlers([
    [intakeJobType, createIntakeHandler(createModelAdapter(llm, 'offline').generateStructured)],
  ]);
}

databaseTest(
  'a new JD supersedes the old route atomically and a resume-only edit triggers another plan',
  async ({ db }) => {
    const [owner, visitor] = await db
      .insert(users)
      .values(['a', 'b'].map((n) => ({ email: n + '@example.test', displayName: n })))
      .returning();
    const ctx = { db, ownerId: owner!.id },
      other = { db, ownerId: visitor!.id },
      id = randomUUID(),
      jdId = randomUUID();
    await beginIntake(ctx, id, { goal: '后端开发' });
    await runNextJob(db, 'initial', intake());
    const first = await readProjectRole(ctx, id);
    const source = {
      kind: 'skill' as const,
      skillId: first.skills.find((a) => a.areaId === 'practice1')!.topics[0]!.skillId,
    };
    const lessonId = await requestLesson(ctx, id, source);
    const doc = { mode: 'text' as const, text: '电商运营，核实报价及平台优惠规则' };
    await saveProjectDocument(ctx, id, 'job_description', jdId, doc);
    await saveProjectDocument(ctx, id, 'job_description', jdId, doc);
    await expect(startInterview(ctx, id, randomUUID())).rejects.toMatchObject({ code: 'conflict' });
    await expect(requestLesson(ctx, id, source)).rejects.toMatchObject({ code: 'conflict' });
    expect(await runNextJob(db, 'refresh', intake())).toBe(true);
    const lessons = registerJobHandlers([
      [
        lessonJobType,
        createLessonHandler(createModelAdapter(new FakeLLM(), 'offline').generateStructured),
      ],
    ]);
    expect(await runNextJob(db, 'lesson', lessons)).toBe(true);
    expect((await readLesson(ctx, id, lessonId))?.roleConfigVersion).toBe(first.version);
    const second = await readProjectRole(ctx, id);
    expect(second.version).not.toEqual(first.version);
    expect(second.name).toContain('电商运营');
    expect(second.roleId).toBe('open');
    expect(second.skills[0]?.topics[0]?.title).toContain('核实报价');
    expect(second.skills[0]?.topics[0]?.skillId).not.toBe(source.skillId);
    expect(await readProjectRole(ctx, id, first.version)).toEqual(first);
    await expect(readProjectRole(other, id, first.version)).rejects.toMatchObject({
      code: 'project_not_found',
    });
    expect(await runNextJob(db, 'duplicate', intake())).toBe(false);
    const resume = '我负责核对物流交期和盘点。';
    await saveProjectDocument(ctx, id, 'resume', randomUUID(), { mode: 'text', text: resume });
    const llm = new FakeLLM(),
      spy = vi.spyOn(llm, 'complete');
    await runNextJob(db, 'refresh', intake(llm));
    const req = spy.mock.calls[0]![0].messages;
    expect(JSON.stringify(req)).toContain(resume);
    expect(JSON.stringify(req)).not.toContain('后端开发');
    const current = await readProjectRole(ctx, id);
    expect(current.version).not.toBe(second.version);
    expect(current.skills).toEqual(second.skills);
    expect(await readProjectRole(ctx, id, second.version)).toEqual(second);
    const mid = randomUUID();
    await startInterview(ctx, id, mid);
    const interview = await readInterview(ctx, id, mid);
    expect(interview?.state.roleVersion).toBe(current.version);
    expect(interview?.jdId).toBe(jdId);
    expect(interview?.state.plan).toHaveLength(2);
    expect(interview?.state.plan.every((t) => t.skillIds[0]?.startsWith('open.'))).toBe(true);
  },
);

databaseTest(
  'a failed refresh can be retried and a late result cannot publish over newer materials',
  async ({ db }) => {
    const [user] = await db
      .insert(users)
      .values({ email: 'retry@example.test', displayName: 'test' })
      .returning();
    const ctx = { db, ownerId: user!.id },
      id = randomUUID();
    const change = (text: string) =>
      saveProjectDocument(ctx, id, 'job_description', randomUUID(), { mode: 'text', text });
    await beginIntake(ctx, id, { goal: '后端开发' });
    await runNextJob(db, 'initial', intake());
    const initial = await readProject(ctx, id);
    await change('电商运营');
    const llm = new FakeLLM();
    const complete = llm.complete.bind(llm);
    vi.spyOn(llm, 'complete').mockImplementationOnce(async (...args) => {
      await change('前端开发');
      return complete(...args);
    });
    expect(await runNextJob(db, 'obsolete', intake(llm))).toBe(true);
    expect((await readProject(ctx, id))?.roleConfigVersion).toBe(initial?.roleConfigVersion);
    const fail = intake(
      new FakeLLM({
        'planner.intake': [{ fail: true }, { fail: true }, { fail: true }, { fail: true }],
      }),
    );
    for (let i = 0; i < 2; i++) {
      await db
        .update(jobs)
        .set({ runAfter: new Date(0) })
        .where(eq(jobs.status, 'queued'));
      await runNextJob(db, 'fails', fail);
    }
    expect((await readProject(ctx, id))?.roleConfigVersion).toBe(initial?.roleConfigVersion);
    await expect(startInterview(ctx, id, randomUUID())).rejects.toMatchObject({ code: 'conflict' });
    await retryIntake(ctx, id);
    expect(await runNextJob(db, 'retry', intake())).toBe(true);
    expect((await readProjectRole(ctx, id)).name).toContain('前端开发');
  },
);

databaseTest(
  'a queued preparation cannot publish from an archived route after a document change',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'before@example.test', displayName: 'before' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const id = randomUUID();
    await beginIntake(ctx, id, { goal: '前端开发' });
    await runNextJob(db, 'initial', intake());
    const role = await readProjectRole(ctx, id);
    const source = {
      kind: 'skill' as const,
      skillId: role.skills.find((a) => a.areaId === 'practice1')!.topics[0]!.skillId,
    };
    const lessonId = await requestLesson(ctx, id, source, 'prepare');
    await saveProjectDocument(ctx, id, 'job_description', randomUUID(), {
      mode: 'text',
      text: '电商运营，核实报价及平台优惠规则',
    });
    await runNextJob(db, 'refresh', intake());
    const adapter = createModelAdapter(new FakeLLM(), 'offline');
    const generate = vi.spyOn(adapter, 'generateStructured');
    await runNextJob(
      db,
      'lesson',
      registerJobHandlers([['lesson.prepare', createLessonHandler(adapter.generateStructured)]]),
    );
    expect(await readLesson(ctx, id, lessonId)).toBeNull();
    expect(generate).not.toHaveBeenCalled();
    const [job] = await db.select().from(jobs).where(eq(jobs.id, lessonId));
    expect(job?.status).toBe('failed');
  },
);
