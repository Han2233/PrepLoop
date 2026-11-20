import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import type { AppDatabase } from '../db/client';
import { readPrepChecklist } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import { jobs, llmCalls, prepChecklists, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { buildDemonstratedObservation } from '../domain/skill-status';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { enqueueJob, getJobStatus } from './jobs';
import {
  preparationView,
  prepJobType,
  requestPreparation,
  skillLearningView,
} from './prep-checklists';
import { createPrepHandler } from './prepare-checklist-job';
import { saveProjectDocument } from './project-documents';
import { createProject } from './projects';

const resume = '📝 样例项目。用联合索引优化查询。';
const jd = '岗位练习要求：解释写接口重试。';
const resumeItem = {
  skillId: 'backend.database.index-plan',
  priority: 'medium',
  reason: '练习说明选用索引的理由。',
  evidence: [{ source: 'resume', quote: '用联合索引优化查询' }],
};
const jdItem = {
  skillId: 'backend.api.idempotency',
  priority: 'high',
  reason: '用一个请求重放例子说明接口如何处理重试。',
  evidence: [{ source: 'job_description', quote: '解释写接口重试' }],
};
const valid = { items: [resumeItem, jdItem] };
const invalid = {
  items: [{ ...resumeItem, evidence: [{ source: 'resume', quote: '正文没有这一句' }] }],
};
async function setup(db: AppDatabase) {
  const [a, b] = await db
    .insert(users)
    .values(['a', 'b'].map((name) => ({ displayName: name, email: name + '@example.test' })))
    .returning();
  const ctx = { db, ownerId: a!.id },
    other = { db, ownerId: b!.id };
  const { id } = await createProject(ctx, randomUUID(), {
    title: '准备清单测试',
    roleId: 'backend',
  });
  const resumeId = randomUUID(),
    jdId = randomUUID();
  const project = async () => (await readProject(ctx, id))!;
  const expected = { resumeId, jdId, roleConfigVersion: (await project()).roleConfigVersion };
  const save = async () => {
    await saveProjectDocument(ctx, id, 'resume', resumeId, { mode: 'text', text: resume });
    await saveProjectDocument(ctx, id, 'job_description', jdId, { mode: 'text', text: jd });
  };
  return { ctx, other, id, project, expected, save };
}
function workerWith(...outputs: unknown[]) {
  const adapter = createModelAdapter(
    new FakeLLM({ [prepJobType]: outputs.map((output) => ({ content: JSON.stringify(output) })) }),
    'fake',
  );
  return registerJobHandlers([[prepJobType, createPrepHandler(adapter.generateStructured)]]);
}

databaseTest(
  'derives live status on a pinned checklist and isolates the skill, project, owner and quote',
  async ({ db }) => {
    const { ctx, other, id, project, expected, save } = await setup(db);
    await save();
    const list = await requestPreparation(ctx, id, expected);
    await runNextJob(db, 'worker', workerWith(valid));
    const skill = resumeItem.skillId;
    const view = () => skillLearningView(ctx, id, list, skill);
    expect(await view()).toMatchObject({ progress: { status: 'unverified' }, activity: [] });
    const otherProject = (
      await createProject(ctx, randomUUID(), { title: '另一岗位项目', roleId: 'backend' })
    ).id;
    expect(await skillLearningView(other, id, list, skill)).toBeNull();
    expect(await skillLearningView(ctx, otherProject, list, skill)).toBeNull();
    expect(await skillLearningView(ctx, id, randomUUID(), skill)).toBeNull();
    expect(await skillLearningView(ctx, id, '', skill)).toBeNull();
    expect(await skillLearningView(ctx, id, list, 'ai_app.rag.chunking')).toBeNull();
    const turn = {
      id: randomUUID(),
      revisionId: randomUUID(),
      speakerRole: 'candidate',
      text: '我先看查询计划，再调整索引顺序。',
    };
    const quote = '先看查询计划';
    const evidence = {
      utteranceId: turn.id,
      revisionId: turn.revisionId,
      charStart: 1,
      charEnd: 1 + quote.length,
      quote,
    };
    const record = buildDemonstratedObservation(turn, {
      skillId: skill,
      verdict: 'keep',
      summary: '用查询计划解释索引调整。',
      evidence,
    })!;
    await db
      .insert(skillObservations)
      .values({ ...record, ownerId: ctx.ownerId, projectId: otherProject });
    expect((await view())?.progress.status).toBe('unverified');
    await db.insert(skillObservations).values({ ...record, ownerId: ctx.ownerId, projectId: id });
    expect(await view()).toMatchObject({
      progress: { status: 'demonstrated', answer: evidence },
      activity: [{ quote }],
    });
    const live = await preparationView(ctx, await project(), expected.roleConfigVersion);
    expect(live.checklist?.items.find((item) => item.skillId === skill)?.progress).toEqual({
      status: 'demonstrated',
      answer: evidence,
    });
    expect(
      live.checklist?.items.find((item) => item.skillId === jdItem.skillId)?.progress.status,
    ).toBe('unverified');
    await db.insert(skillObservations).values({
      ...record,
      ownerId: ctx.ownerId,
      projectId: id,
      kind: 'finding',
      sourceType: 'finding',
      sourceId: randomUUID(),
      issueType: 'knowledge_gap',
      verdict: 'withdraw',
      summary: 'withdrawn detail',
    });
    expect((await view())?.activity).toHaveLength(1);
    const next = { ...expected, jdId: randomUUID() };
    await saveProjectDocument(ctx, id, 'job_description', next.jdId, {
      mode: 'text',
      text: '第二版岗位。',
    });
    await requestPreparation(ctx, id, next);
    await runNextJob(db, 'worker', workerWith({ items: [] }));
    expect(await view()).toMatchObject({
      versions: { jdId: expected.jdId, jdVersion: 1 },
      progress: { status: 'demonstrated' },
    });
    const stored = await readPrepChecklist(ctx, id, { id: list });
    expect(stored?.items[0]).not.toHaveProperty('progress');
  },
);

databaseTest(
  'isolates projects of the same owner and plans an AI role from its own catalog',
  async ({ db }) => {
    const { ctx, id, expected, save } = await setup(db);
    await save();
    const ai = (await createProject(ctx, randomUUID(), { title: '检索工程练习', roleId: 'ai_app' }))
      .id;
    const aiResume = randomUUID(),
      aiJd = randomUUID();
    await saveProjectDocument(ctx, ai, 'resume', aiResume, {
      mode: 'text',
      text: '参与图书目录整理。',
    });
    await saveProjectDocument(ctx, ai, 'job_description', aiJd, {
      mode: 'text',
      text: '岗位要求解释文档切分与检索验证。',
    });
    const aiProject = (await readProject(ctx, ai))!;
    const inputs = {
      resumeId: aiResume,
      jdId: aiJd,
      roleConfigVersion: aiProject.roleConfigVersion,
    };
    await expect(
      requestPreparation(ctx, ai, { ...inputs, resumeId: expected.resumeId }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const invalidJob = await enqueueJob(ctx, {
      type: prepJobType,
      idempotencyKey: 'mismatched-versions',
      payload: {
        ...inputs,
        projectId: ai,
        resumeId: expected.resumeId,
        promptVersion: '1',
      },
    });
    await runNextJob(db, 'worker', workerWith());
    expect(await getJobStatus(ctx, invalidJob)).toMatchObject({
      status: 'failed',
      lastError: 'prep_missing_documents',
    });
    expect(await db.select().from(llmCalls)).toHaveLength(0);
    await requestPreparation(ctx, ai, inputs);
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    await runNextJob(
      db,
      'worker',
      registerJobHandlers([[prepJobType, createPrepHandler(adapter.generateStructured)]]),
    );
    const { checklist } = await preparationView(ctx, aiProject, aiProject.roleConfigVersion);
    expect(checklist?.items).toContainEqual(
      expect.objectContaining({
        skillId: 'ai_app.rag.chunking',
        evidence: [expect.objectContaining({ source: 'job_description' })],
      }),
    );
    expect(checklist!.items.every(({ skillId }) => skillId.startsWith('ai_app.'))).toBe(true);
    expect(await readPrepChecklist(ctx, id)).toBeNull();
  },
);

databaseTest(
  'pins each job to its documents, keeps stale results available and shares each source observation once',
  async ({ db }) => {
    const { ctx, other, id, project, expected, save } = await setup(db);
    await expect(requestPreparation(ctx, id, expected)).rejects.toMatchObject({
      code: 'prep_missing_documents',
    });
    await save();
    await expect(requestPreparation(other, id, expected)).rejects.toMatchObject({
      code: 'project_not_found',
    });
    await expect(
      requestPreparation(ctx, id, { ...expected, resumeId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const [jobId, again] = await Promise.all([
      requestPreparation(ctx, id, expected),
      requestPreparation(ctx, id, expected),
    ]);
    expect(jobId).toBe(again);
    expect(await getJobStatus(other, jobId)).toBeNull();
    const next = { ...expected, jdId: randomUUID() };
    await saveProjectDocument(ctx, id, 'job_description', next.jdId, {
      mode: 'text',
      text: '岗位新要求：准备设计联合索引。',
    });
    const newJob = await requestPreparation(ctx, id, next);
    expect(newJob).not.toBe(jobId);
    await runNextJob(db, 'worker', workerWith(invalid, valid));
    const stale = await preparationView(ctx, await project(), expected.roleConfigVersion);
    expect(stale).toMatchObject({
      isCurrent: false,
      checklist: { id: jobId, resumeVersion: 1, jdVersion: 1, provider: 'fake' },
      job: { id: newJob, status: 'queued' },
    });
    expect(stale.checklist!.items.map((i) => i.priority)).toEqual(['high', 'medium']);
    for (const item of stale.checklist!.items) {
      const [evidence] = item.evidence;
      expect(
        (evidence!.source === 'resume' ? resume : jd).slice(evidence!.charStart, evidence!.charEnd),
      ).toBe(evidence!.quote);
    }
    expect(stale.checklist!.items[1]!.reference).toMatchObject({
      cardId: expect.stringContaining('card.backend.'),
      sourceUrl: expect.stringMatching(/^https:/),
    });
    const observations = await db.select().from(skillObservations);
    expect(observations.map((o) => [o.kind, o.sourceId, o.summary])).toEqual(
      expect.arrayContaining([
        ['resume_claim', expected.resumeId, '用联合索引优化查询'],
        ['jd_requirement', expected.jdId, '解释写接口重试'],
      ]),
    );
    const [list] = await db.select().from(prepChecklists);
    const [call] = await db.select().from(llmCalls).where(eq(llmCalls.id, list!.llmCallId));
    expect(call).toMatchObject({
      ownerId: ctx.ownerId,
      relatedId: jobId,
      promptRef: stale.checklist!.promptRef,
      attempt: 2,
      status: 'succeeded',
    });
    await runNextJob(
      db,
      'worker',
      workerWith({
        items: [
          {
            ...resumeItem,
            evidence: [
              ...resumeItem.evidence,
              { source: 'job_description', quote: '设计联合索引' },
            ],
          },
        ],
      }),
    );
    expect(await preparationView(ctx, await project(), expected.roleConfigVersion)).toMatchObject({
      isCurrent: true,
      checklist: { id: newJob, jdVersion: 2 },
    });
    expect(await db.select().from(prepChecklists)).toHaveLength(2);
    expect(await db.select().from(skillObservations)).toHaveLength(3);
    expect(await readPrepChecklist(other, id)).toBeNull();
    expect(await preparationView(other, await project(), expected.roleConfigVersion)).toMatchObject(
      { job: null, checklist: null },
    );
    await expect(requestPreparation(ctx, id, expected)).rejects.toMatchObject({ code: 'conflict' });
  },
);

databaseTest(
  'rejects invented evidence, retries a failed job explicitly and recovers a committed checklist without another model call',
  async ({ db }) => {
    const { ctx, other, id, project, expected, save } = await setup(db);
    await save();
    const jobId = await requestPreparation(ctx, id, expected);
    await runNextJob(db, 'worker', workerWith(invalid, invalid));
    expect(await getJobStatus(ctx, jobId)).toMatchObject({
      status: 'failed',
      lastError: 'prep_invalid_output',
    });
    expect(await db.select().from(prepChecklists)).toHaveLength(0);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
    await requestPreparation(ctx, id, expected, randomUUID());
    expect((await getJobStatus(ctx, jobId))?.status).toBe('failed');
    await expect(requestPreparation(other, id, expected, jobId)).rejects.toMatchObject({
      code: 'project_not_found',
    });
    expect(await requestPreparation(ctx, id, expected, jobId)).toBe(jobId);
    await runNextJob(db, 'worker', workerWith({ items: [] }));
    expect(await preparationView(ctx, await project(), expected.roleConfigVersion)).toMatchObject({
      isCurrent: true,
      checklist: { id: jobId, items: [] },
    });
    // Reproduce a crash after the result transaction and before the worker acknowledges success.
    await db.update(jobs).set({ status: 'queued', attempts: 0 }).where(eq(jobs.id, jobId));
    await runNextJob(db, 'recovery', workerWith());
    expect((await getJobStatus(ctx, jobId))?.status).toBe('succeeded');
    expect(await db.select().from(llmCalls)).toHaveLength(3);
    expect(await db.select().from(prepChecklists)).toHaveLength(1);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
  },
);
