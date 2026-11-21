import { reviewDetail } from './review-detail';
import { latestReportId, listInterviews } from '../db/repositories/interviews';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { reviewPromptRefs } from '../agents/reviewer';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { loadRoleConfig } from '../content/load-role-config';
import { retryFailedJob } from '../db/repositories/jobs';
import { databaseTest } from '../db/testing/database-test';
import type { AppDatabase } from '../db/client';
import {
  jobs,
  learningTasks,
  llmCalls,
  qaItems,
  reviews,
  skillObservations,
  users,
} from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { saveInterviewSettings } from './account';
import { createInterviewHandler } from './interview-job';
import {
  startInterview,
  submitInterviewAnswer,
  finishInterview,
  interviewJobType,
} from './interviews';
import { enqueueJob } from './jobs';
import { createProject } from './projects';
import { saveProjectDocument } from './project-documents';
import { createReviewHandler } from './review-job';
import { queueReview, readCompletedReview, reviewJobType } from './reviews';

async function archive(db: AppDatabase) {
  const [owner, outsider] = await db
    .insert(users)
    .values(
      ['owner', 'outsider'].map((displayName) => ({
        displayName,
        email: displayName + '@example.test',
      })),
    )
    .returning();
  const ctx = { db, ownerId: owner!.id },
    other = { db, ownerId: outsider!.id };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '归档测试',
    roleId: 'backend',
  });
  const resumeId = randomUUID(),
    interviewId = randomUUID();
  await saveProjectDocument(ctx, projectId, 'resume', resumeId, {
    mode: 'text',
    text: '合成简历初版',
  });
  await saveInterviewSettings(ctx, { mainQuestionCount: 2, maxFollowUps: 1 });
  await startInterview(ctx, projectId, interviewId);
  await saveProjectDocument(ctx, projectId, 'resume', randomUUID(), {
    mode: 'text',
    text: '合成简历新版',
  });
  const steps = registerJobHandlers([
    [
      interviewJobType,
      createInterviewHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
    ],
  ]);
  const step = () => runNextJob(db, 'interview', steps);
  await step();
  const answers = ['我会先核对输入，再提交。', '我会比较两个样本的结果。'];
  for (const [i, answer] of answers.entries()) {
    await submitInterviewAnswer(ctx, projectId, interviewId, i + 1, answer);
    await step();
    await step();
  }
  await finishInterview(ctx, projectId, interviewId);
  const [job] = await db.select().from(jobs).where(eq(jobs.type, reviewJobType));
  const [first, follow, last] = await db.select().from(qaItems).orderBy(qaItems.seq);
  const source = { projectId, interviewId, revisionId: first!.revisionId };
  return {
    ctx,
    other,
    source,
    first: first!,
    follow: follow!,
    last: last!,
    answers,
    resumeId,
    job: job!,
  };
}

databaseTest(
  'resumes a legacy review by question and atomically publishes traceable findings and actions once',
  async ({ db }) => {
    const { ctx, other, source, first, follow, last, answers, resumeId, job } = await archive(db);
    const role = await loadRoleConfig('backend');
    const criterion = role.criteria.find(
      (c) => first.skillIds.includes(c.skillId) && !c.deprecated,
    )!;
    const proposal = {
      skillId: criterion.skillId,
      criterionId: criterion.criterionId,
      issueType: null,
      claim: '能说明检查顺序。',
      evidence: [{ utteranceId: first.answerUtteranceIds[0], quote: answers[0] }],
      passageIds: [],
      suggestion: null,
    };
    const gap = {
      ...proposal,
      issueType: 'unclear_expression',
      claim: '检查对象的说明不够具体。',
      suggestion: '请举一个输入样例。',
    };
    const invalid = {
      ...gap,
      evidence: [{ utteranceId: first.answerUtteranceIds[0], quote: '没有说过的片段' }],
    };
    await db
      .update(jobs)
      .set({
        payload: source,
        idempotencyKey: ctx.ownerId + '/' + source.revisionId,
        maxAttempts: 1,
      })
      .where(eq(jobs.id, job.id));
    const fake = new FakeLLM({
      'review.generate': [
        { content: JSON.stringify({ findings: [proposal, gap, invalid, gap] }) },
        { fail: true },
      ],
      'review.verify': [
        {
          content: JSON.stringify({
            decisions: [
              { draftId: 1, verdict: 'keep', reason: '与原话一致。' },
              { draftId: 2, verdict: 'revise', replacement: gap, reason: '收窄范围。' },
              { draftId: 3, verdict: 'keep', reason: '待程序核对。' },
              { draftId: 4, verdict: 'withdraw', reason: '与前项重复。' },
            ],
          }),
        },
      ],
    });
    const model = createModelAdapter(fake, 'test-model');
    const drafts: string[] = [];
    async function run(generate: typeof model.generateStructured) {
      return runNextJob(
        db,
        'review',
        registerJobHandlers([
          [
            reviewJobType,
            createReviewHandler((input) => {
              if (input.purpose === 'review.generate') drafts.push(input.messages[0]!.content);
              return generate(input);
            }),
          ],
        ]),
      );
    }
    await run(model.generateStructured);
    const [reserved] = await db.select().from(reviews);
    expect(reserved).toMatchObject({
      status: 'generating',
      resumeId,
      roleConfigVersion: role.version,
      rubricVersion: role.rubricVersion,
      promptRefs: reviewPromptRefs,
    });
    expect(await readCompletedReview(ctx, source.projectId, reserved!.id)).toBeNull();
    expect(await reviewDetail(ctx, source.projectId, reserved!.id)).toBeNull();
    expect(await db.select().from(learningTasks)).toHaveLength(0);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
    expect(JSON.parse(drafts[0]!)).toMatchObject({
      documents: { resume: '合成简历初版' },
      dialogue: [{ utteranceId: first.questionUtteranceIds[0] }, { text: answers[0] }],
    });
    expect(JSON.parse(drafts[0]!).followUpIndex).toBe(0);
    expect(JSON.parse(drafts[1]!).followUpIndex).toBe(1);
    expect(
      JSON.parse(drafts[1]!).dialogue.map((u: { utteranceId: string }) => u.utteranceId),
    ).toEqual([
      ...first.questionUtteranceIds,
      ...first.answerUtteranceIds,
      ...follow.questionUtteranceIds,
      ...follow.answerUtteranceIds,
    ]);
    await retryFailedJob(ctx, reviewJobType, job.id);
    const offline = createModelAdapter(new FakeLLM(), 'test-model');
    await run(offline.generateStructured);
    expect(drafts).toHaveLength(3);
    expect(drafts[2]).toBe(drafts[1]);
    const completed = await readCompletedReview(ctx, source.projectId, reserved!.id);
    expect(completed?.items.map((entry) => entry.item.status)).toEqual([
      'reviewed',
      'reviewed',
      'no_candidate_answer',
    ]);
    expect(completed?.items[2]?.item).toMatchObject({ qaItemId: last.id, calls: [] });
    expect(completed?.items[0]?.item).toMatchObject({
      calls: [
        {
          purpose: 'review.generate',
          promptRef: reviewPromptRefs.generate,
          responseModel: 'fake',
          requestedModel: 'test-model',
          params: { responseFormat: 'json_object' },
        },
        { purpose: 'review.verify', promptRef: reviewPromptRefs.verify },
      ],
      retrievalSnapshot: { method: 'bm25-v1', skillIds: first.skillIds },
      criteria: expect.arrayContaining([
        expect.objectContaining({ criterionId: criterion.criterionId }),
      ]),
    });
    expect(completed?.findings).toHaveLength(8);
    const verified = completed!.findings.filter((f) => f.stage === 'verified');
    for (const row of verified)
      expect(completed?.findings.find((f) => f.id === row.draftFindingId)?.stage).toBe('draft');
    expect(verified.find((f) => f.verdict === 'insufficient_evidence')).toMatchObject({
      finding: null,
      decision: { verdict: 'keep' },
      nextAction: null,
      validationErrors: expect.arrayContaining(['evidence[0]:quote_not_found']),
    });
    const effects = await db.select().from(skillObservations);
    expect(effects).toHaveLength(2);
    expect(effects.find((o) => o.kind === 'answer_evidence')).toMatchObject({
      sourceId: first.answerUtteranceIds[0],
      answeredAt: expect.any(Date),
      answerEvidence: {
        revisionId: source.revisionId,
        quote: answers[0],
        charStart: 0,
        charEnd: answers[0]!.length,
      },
    });
    expect(effects.find((o) => o.kind === 'finding')).toMatchObject({
      verdict: 'revise',
      sourceId: verified.find((f) => f.verdict === 'revise')!.id,
    });
    expect(await db.select().from(learningTasks)).toMatchObject([
      {
        activity: 're_answer',
        instruction: gap.suggestion,
        status: 'pending',
        originFindingId: verified.find((f) => f.verdict === 'revise')!.id,
      },
    ]);
    const detail = await reviewDetail(ctx, source.projectId, reserved!.id);
    expect(detail?.questions.map((q) => [q.main, q.followUp, q.answered])).toEqual([
      [1, 0, true],
      [1, 1, true],
      [2, 0, false],
    ]);
    const feedback = detail!.questions[0]!.findings;
    expect(feedback.map((f) => f.verdict)).toEqual([
      'keep',
      'revise',
      'insufficient_evidence',
      'withdraw',
    ]);
    expect(feedback[0]!.criterion).toBe(criterion.description);
    expect(feedback[0]!.evidence[0]).toMatchObject({
      revisionId: source.revisionId,
      utteranceId: first.answerUtteranceIds[0],
      quote: answers[0],
    });
    expect(feedback[1]!.action?.type).toBe('re_answer');
    expect(feedback[2]).toMatchObject({ claim: '', evidence: [], action: null });
    expect(feedback[3]).toMatchObject({ claim: '', evidence: [], action: null });
    expect(await reviewDetail(other, source.projectId, reserved!.id)).toBeNull();
    expect(await reviewDetail(ctx, randomUUID(), reserved!.id)).toBeNull();
    expect(await latestReportId(other, source.projectId, source.interviewId)).toBeNull();
    expect(
      (await listInterviews(ctx, source.projectId)).find((r) => r.id === source.interviewId)
        ?.reviewId,
    ).toBe(reserved!.id);
    expect(await readCompletedReview(other, source.projectId, reserved!.id)).toBeNull();
    expect(await readCompletedReview(ctx, randomUUID(), reserved!.id)).toBeNull();
    expect(await queueReview(ctx, source, role.rubricVersion)).toBe(job.id);
    expect(await run(offline.generateStructured)).toBe(false);
    // Also exercise independent deliveries of the same basis after publication.
    await enqueueJob(ctx, {
      type: reviewJobType,
      idempotencyKey: reserved!.idempotencyKey,
      payload: { ...source, basis: reserved!.idempotencyKey },
    });
    await run(offline.generateStructured);
    expect(drafts).toHaveLength(3);
    expect(await db.select().from(reviews)).toHaveLength(1);
    expect(await db.select().from(learningTasks)).toHaveLength(1);
    expect(await db.select().from(skillObservations)).toHaveLength(2);
    expect(
      (await db.select().from(jobs).where(eq(jobs.type, reviewJobType))).map(
        (j) => j.state.reviewId,
      ),
    ).toEqual([reserved!.id, reserved!.id]);
  },
);

databaseTest(
  'rejects a mismatched owner, project, revision or pinned prompt before calling a model',
  async ({ db }) => {
    const { ctx, other, source, job } = await archive(db);
    await db.update(jobs).set({ status: 'cancelled' }).where(eq(jobs.id, job.id));
    const handlers = registerJobHandlers([[reviewJobType, createReviewHandler()]]);
    for (const [owner, payload, code] of [
      [other, source, 'review_source_missing'],
      [ctx, { ...source, projectId: randomUUID() }, 'review_source_missing'],
      [ctx, { ...source, revisionId: randomUUID() }, 'review_source_missing'],
      [ctx, { ...source, basis: 'previous-prompt' }, 'review_version_changed'],
    ] as const) {
      const id = await enqueueJob(owner, {
        type: reviewJobType,
        idempotencyKey: randomUUID(),
        payload,
      });
      expect(await runNextJob(db, 'review', handlers)).toBe(true);
      expect(await db.select().from(jobs).where(eq(jobs.id, id))).toMatchObject([
        { status: 'failed', lastError: code },
      ]);
    }
    expect(await db.select().from(reviews)).toHaveLength(0);
    expect(await db.select().from(llmCalls).where(eq(llmCalls.relatedType, 'review'))).toHaveLength(
      0,
    );
  },
);
