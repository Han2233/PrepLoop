import { readFile } from 'node:fs/promises';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { readDocument } from '../db/repositories/project-documents';
import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { jobs, users } from '../db/schema';
import { eq } from 'drizzle-orm';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { readProject } from '../db/repositories/projects';
import { readInterview, latestReportId } from '../db/repositories/interviews';
import { beginIntake, createIntakeHandler, intakeJobType, intakeStatus } from './project-intake';
import { readProjectRole, snapshotSchema } from './project-role';
import {
  startInterview,
  interviewJobType,
  submitInterviewAnswer,
  finishInterview,
} from './interviews';
import { createInterviewHandler } from './interview-job';
import { reviewJobType } from './reviews';
import { createReviewHandler } from './review-job';
import { reviewDetail } from './review-detail';
import { startRetake } from './retakes';
import { requestLesson, readLesson, lessonJobType, resolveLesson } from './lessons';
import { createLessonHandler } from './lesson-job';
import { projectSkillMap } from './skill-map';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';

databaseTest(
  'a single goal with no bank survives planning, interview, evidence review, retake and lesson',
  async ({ db }) => {
    const [a, b] = await db
      .insert(users)
      .values(['a', 'b'].map((n) => ({ email: n + '@example.test', displayName: n })))
      .returning();
    const ctx = { db, ownerId: a!.id },
      other = { db, ownerId: b!.id };
    const id = randomUUID(),
      meeting = randomUUID(),
      goal = '算法工程师';
    await beginIntake(ctx, id, { goal });
    await beginIntake(ctx, id, { goal });
    expect(await intakeStatus(other, id)).toBeNull();
    await expect(readProjectRole(other, id)).rejects.toMatchObject({ code: 'project_not_found' });
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createIntakeHandler(generate)],
      [interviewJobType, createInterviewHandler(generate)],
      [reviewJobType, createReviewHandler(generate)],
      [lessonJobType, createLessonHandler(generate)],
    ]);
    const run = () => runNextJob(db, 'test', handlers);
    await run();
    const project = (await readProject(ctx, id))!;
    expect(project.currentResumeId).toBeNull();
    expect(project.currentJdId).toBeNull();
    expect(snapshotSchema.parse(project.intakeSnapshot).bank).toBeNull();
    const role = await readProjectRole(ctx, id);
    expect(role.questionTemplates).toEqual([]);
    expect(await loadKnowledgeCards(role)).toEqual([]);
    const skill = role.skills[0]!.topics[0]!.skillId;
    expect(await projectSkillMap(ctx, id, skill)).toMatchObject({ roleName: goal });
    const source = { kind: 'skill', skillId: skill } as const;
    expect((await resolveLesson(ctx, id, source)).input.retrieval.hits).toEqual([]);
    const lesson = await requestLesson(ctx, id, source);
    await run();
    expect((await readLesson(ctx, id, lesson))?.content.sourcePassageIds).toEqual([]);
    await startInterview(ctx, id, meeting);
    await run();
    const q = (await readInterview(ctx, id, meeting))!.state.turns[0]!;
    expect(q.question).toBeTruthy();
    await submitInterviewAnswer(ctx, id, meeting, 1, '我先定义输入和约束，再用极端输入验证。');
    await finishInterview(ctx, id, meeting);
    // Ending early can leave one superseded interviewer job before the review.
    await run();
    await run();
    const reviewId = await latestReportId(ctx, id, meeting);
    expect(reviewId).toBeTruthy();
    const report = (await reviewDetail(ctx, id, reviewId!))!;
    expect(report.questions[0]?.answered).toBe(true);
    const retake = randomUUID();
    await startRetake(ctx, id, reviewId!, report.questions[0]!.id, retake);
    expect((await readInterview(ctx, id, retake))?.state.turns[0]?.question).toBe(q.question);
    expect(await readLesson(other, id, lesson)).toBeNull();
  },
);

databaseTest(
  'a matching bank supplies its templates and knowledge while preserving the project snapshot',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ displayName: 'test', email: 'bank@example.test' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID();
    await beginIntake(ctx, id, { goal: '后端开发' });
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    await runNextJob(
      db,
      'test',
      registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]),
    );
    const role = await readProjectRole(ctx, id);
    expect(role.roleId).toBe('backend');
    expect(role.questionTemplates.length).toBeGreaterThan(0);
    expect((await loadKnowledgeCards(role)).length).toBeGreaterThan(0);
    expect(role.version).toContain(id);
  },
);

databaseTest(
  'accepts attachments without a goal, preserves originals and rejects changed replays',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ displayName: 'files', email: 'files@example.test' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = randomUUID(),
      storage = new MemoryFileStorage();
    const file = async (name: string) =>
      new File(
        [Uint8Array.from(await readFile(new URL('../storage/fixtures/' + name, import.meta.url)))],
        name,
      );
    const resume = await file('text-sample.pdf'),
      jd = await file('text-sample.docx');
    await expect(
      beginIntake(ctx, id, { resume, jd: new File(['invalid'], 'broken.pdf') }, storage),
    ).rejects.toMatchObject({ code: 'document_format' });
    expect(await readProject(ctx, id)).toBeUndefined();
    await beginIntake(ctx, id, { resume, jd }, storage);
    await beginIntake(ctx, id, { resume, jd }, storage);
    await expect(beginIntake(ctx, id, { jd }, storage)).rejects.toMatchObject({ code: 'conflict' });
    const project = (await readProject(ctx, id))!;
    for (const [kind, version, name] of [
      ['resume', project.currentResumeId, resume.name],
      ['job_description', project.currentJdId, jd.name],
    ] as const) {
      expect(await readDocument(ctx, id, kind, version!)).toMatchObject({
        sourceName: name,
        versionNo: 1,
        sourceAssetId: expect.any(String),
      });
    }
  },
);

databaseTest(
  'a matching failure retries the locked route without regenerating it',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ displayName: 'test', email: 'retry@example.test' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const id = randomUUID();
    await beginIntake(ctx, id, { goal: '访谈主持人面试' });
    const fake = new FakeLLM({
      'planner.match': [{ fail: true }, { content: JSON.stringify({ bank: null, matches: [] }) }],
    });
    const complete = vi.spyOn(fake, 'complete');
    const generate = createModelAdapter(fake, 'offline').generateStructured;
    const handlers = registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]);
    await runNextJob(db, 'first', handlers);
    const existing = await intakeStatus(ctx, id);
    const [row] = await db.select().from(jobs).where(eq(jobs.id, existing!.id));
    expect(row?.step).toBe('matching');
    expect((await readProject(ctx, id))?.intakeSnapshot).toBeNull();
    await db
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(eq(jobs.id, existing!.id));
    await runNextJob(db, 'retry', handlers);
    const snapshot = snapshotSchema.parse((await readProject(ctx, id))!.intakeSnapshot);
    expect(snapshot.plan.roleName).toBe('访谈主持人面试');
    expect(snapshot.matching?.promptRef).toContain('planner.intake.match@1#');
    expect(complete.mock.calls.map(([request]) => request.purpose)).toEqual([
      'planner.intake',
      'planner.match',
      'planner.match',
    ]);
  },
);
