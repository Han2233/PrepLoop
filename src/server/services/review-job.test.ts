import {
  addSupplement,
  reportSupplements,
  questionSupplements,
  retrySupplement,
  createSupplementHandler,
  supplementJobType,
} from './fact-supplements';
import { startRetake, answerComparison, reportComparisons } from './retakes';
import { lessonRetakeTarget, pendingLessonRetake } from './classroom';
import { readInterview } from '../db/repositories/interviews';
import { uploadAnswerClip, pollAnswerClip } from './answer-clips';
import { pcmWav } from '../../lib/answer-recording';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { resolveLesson, requestLesson, readLesson, lessonJobType } from './lessons';
import { projectSkillMap } from './skill-map';
import { completeLesson } from './classroom';
import { createLessonHandler } from './lesson-job';
import { reviewDetail } from './review-detail';
import { latestReportId, listInterviews } from '../db/repositories/interviews';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { productReviewPromptRefs } from '../agents/reviewer';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { loadRoleConfig } from '../content/load-role-config';
import { retryFailedJob } from '../db/repositories/jobs';
import { databaseTest } from '../db/testing/database-test';
import type { AppDatabase } from '../db/client';
import { publicCards, type PublicCard } from '../domain/public-bank';
import {
  actionPlans,
  interviews,
  findings as findingTable,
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
import { createReviewHandler, createV2ReviewHandler } from './review-job';
import {
  actionPlanJobType,
  createActionPlanHandler,
  pendingActionsByReview,
  reviewActionItems,
} from './action-plans';
import {
  listPendingReviewActions,
  queueReview,
  reviewKey,
  readCompletedReview,
  readReviewPreview,
  retryReview,
  reviewJobType,
} from './reviews';

async function archive(
  db: AppDatabase,
  material?: string,
  answerLast = false,
  publicCard?: PublicCard,
) {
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
  const resumeId = randomUUID();
  // Seed the interview with the index-plan topic, which has a reference for the knowledge action.
  const interviewId = '00000000-3590-465c-8394-a32bd309b726';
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
  if (material || publicCard) {
    const active = await readInterview(ctx, projectId, interviewId);
    const state = active!.state;
    await db
      .update(interviews)
      .set({
        state: {
          ...state,
          turns: material ? [{ ...state.turns[0]!, material }] : state.turns,
          plan: publicCard
            ? state.plan.map((topic, index) =>
                index === 0
                  ? {
                      ...topic,
                      practice: {
                        ...topic.practice,
                        approach: 'baseline',
                        recentQuestions: [],
                        format: 'foundation',
                        publicCard,
                      },
                    }
                  : topic,
              )
            : state.plan,
        },
      })
      .where(eq(interviews.id, interviewId));
  }
  const answers = [
    '我会先核对输入。我认为 EXPLAIN ANALYZE 不会实际执行查询。',
    '我会比较两个样本的结果。',
  ];
  for (const [i, answer] of answers.entries()) {
    await submitInterviewAnswer(ctx, projectId, interviewId, i + 1, answer);
    await step();
    await step();
  }
  if (answerLast) await submitInterviewAnswer(ctx, projectId, interviewId, 3, '我先看执行计划。');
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

it('fits all review prompt revisions in the queue key even with a long rubric version', () => {
  const key = reviewKey('x'.repeat(36), 'v'.repeat(80));
  expect(key.length).toBeLessThanOrEqual(256);
  expect(key).not.toBe(reviewKey('x'.repeat(36), 'v'.repeat(79)));
});

databaseTest(
  'resumes a legacy review by question and atomically publishes traceable findings and actions once',
  async ({ db }) => {
    const material = '旧计划读取了全部数据。新计划读取了部分数据。';
    const { ctx, other, source, first, follow, last, answers, resumeId, job } = await archive(
      db,
      material,
    );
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
    const knowledge = {
      ...gap,
      issueType: 'knowledge_gap',
      mistakenQuote: 'EXPLAIN ANALYZE 不会实际执行查询',
      claim: '回答把 EXPLAIN ANALYZE 当成了只估算的操作。',
      passageIds: ['card.backend.measure-query-plan#p1'],
      suggestion: '对照执行计划资料，说明何时会实际执行查询。',
    };
    const details = {
      ...gap,
      issueType: 'missing_project_detail',
      suggestion: '补充你负责的步骤。',
    };
    const context = {
      ...gap,
      issueType: 'insufficient_context',
      suggestion: '说明这里指哪一种输入。',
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
        {
          content: JSON.stringify({
            findings: [proposal, knowledge, invalid, gap, knowledge, details, context],
          }),
        },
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
              { draftId: 5, verdict: 'keep', reason: '实际执行行为与回答有出入。' },
              { draftId: 6, verdict: 'keep', reason: '需补充个人分工。' },
              { draftId: 7, verdict: 'keep', reason: '指代需澄清。' },
            ].map((decision) =>
              decision.verdict === 'withdraw'
                ? decision
                : { ...decision, evidenceCheck: { relation: 'candidate_only' } },
            ),
          }),
        },
      ],
    });
    const model = createModelAdapter(fake, 'test-model');
    const materialModel = createModelAdapter(new FakeLLM(), 'test-model');
    const drafts: string[] = [];
    async function run(generate: typeof model.generateStructured) {
      return runNextJob(
        db,
        'review',
        registerJobHandlers([
          [
            reviewJobType,
            createReviewHandler((input) => {
              if (input.prompt.id === 'review.material_boundary')
                return materialModel.generateStructured(input);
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
      promptRefs: productReviewPromptRefs,
    });
    expect(await readCompletedReview(ctx, source.projectId, reserved!.id)).toBeNull();
    expect(await reviewDetail(ctx, source.projectId, reserved!.id)).toBeNull();
    expect(await db.select().from(learningTasks)).toHaveLength(0);
    expect(await listPendingReviewActions(ctx)).toEqual([]);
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
        { purpose: 'review.verify', promptRef: productReviewPromptRefs.materialBoundary },
        {
          purpose: 'review.generate',
          promptRef: productReviewPromptRefs.generate,
          responseModel: 'fake',
          requestedModel: 'test-model',
          params: { responseFormat: 'json_object' },
        },
        { purpose: 'review.verify', promptRef: productReviewPromptRefs.verify },
      ],
      retrievalSnapshot: { method: 'bm25-v1', skillIds: first.skillIds },
      criteria: expect.arrayContaining([
        expect.objectContaining({ criterionId: criterion.criterionId }),
      ]),
    });
    expect(completed?.findings).toHaveLength(14);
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
    expect(effects).toHaveLength(5);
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
    expect(effects.find((o) => o.kind === 'finding' && o.verdict === 'revise')).toMatchObject({
      verdict: 'revise',
      sourceId: verified.find((f) => f.verdict === 'revise')!.id,
    });
    const tasks = await listPendingReviewActions(ctx);
    expect(tasks).toHaveLength(4);
    for (const [draftId, activity, instruction] of [
      [2, 're_answer', gap.suggestion],
      [5, 'learn', knowledge.suggestion],
      [6, 'supply_facts', details.suggestion],
      [7, 'clarify', context.suggestion],
    ] as const) {
      const findingId = verified.find((f) => f.decision?.draftId === draftId)!.id;
      expect(tasks).toContainEqual(
        expect.objectContaining({
          projectId: source.projectId,
          reviewId: reserved!.id,
          findingId,
          activity,
          instruction,
        }),
      );
    }
    expect(await listPendingReviewActions(other)).toEqual([]);
    const lessonSource = {
      kind: 'finding' as const,
      reviewId: reserved!.id,
      findingId: tasks.find((t) => t.activity === 'learn')!.findingId,
    };
    expect(await lessonRetakeTarget(ctx, source.projectId, lessonSource)).toEqual({
      reviewId: lessonSource.reviewId,
      qaItemId: first.id,
    });
    expect(await lessonRetakeTarget(other, source.projectId, lessonSource)).toBeNull();
    expect(await pendingLessonRetake(ctx, source.projectId, lessonSource)).toMatchObject({
      qaItemId: first.id,
    });
    expect(await pendingLessonRetake(other, source.projectId, lessonSource)).toBeNull();
    expect(
      await lessonRetakeTarget(ctx, source.projectId, {
        ...lessonSource,
        findingId: completed!.findings.find((f) => f.stage === 'draft')!.id,
      }),
    ).toBeNull();
    const prepared = await resolveLesson(ctx, source.projectId, lessonSource);
    expect(prepared.input.materials.feedback).toMatchObject({
      claim: knowledge.claim,
      instruction: knowledge.suggestion,
      quotes: [answers[0]],
    });
    expect(prepared.input.materials.feedback?.question).toBeTruthy();
    await expect(requestLesson(other, source.projectId, lessonSource)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      requestLesson(ctx, source.projectId, {
        ...lessonSource,
        findingId: tasks.find((t) => t.activity === 'clarify')!.findingId,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const lessonId = await requestLesson(ctx, source.projectId, lessonSource);
    await runNextJob(
      db,
      'lesson',
      registerJobHandlers([[lessonJobType, createLessonHandler(offline.generateStructured)]]),
    );
    expect(await readLesson(ctx, source.projectId, lessonId)).toMatchObject({
      source: lessonSource,
      learningTaskId: prepared.taskId,
      skillId: criterion.skillId,
    });
    const detail = await reviewDetail(ctx, source.projectId, reserved!.id);
    expect(detail?.questions.map((q) => q.material)).toEqual([material, material, undefined]);
    expect(detail?.speech.some((line) => line.text.includes(material))).toBe(false);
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
      'keep',
      'keep',
      'keep',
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
    expect(await db.select().from(learningTasks)).toHaveLength(4);
    expect(await db.select().from(skillObservations)).toHaveLength(5);
    expect(
      (await db.select().from(jobs).where(eq(jobs.type, reviewJobType))).map(
        (j) => j.state.reviewId,
      ),
    ).toEqual([reserved!.id, reserved!.id]);
    // A replacement can complete without retaining any of the previous report's actions.
    const replacementId = randomUUID();
    await db.insert(reviews).values({
      ...reserved!,
      id: replacementId,
      idempotencyKey: randomUUID(),
      status: 'generating',
      completedAt: null,
    });
    expect(await listPendingReviewActions(ctx)).toEqual(tasks);
    expect(await pendingActionsByReview(ctx)).toMatchObject([
      {
        reviewId: reserved!.id,
        ranking: 'unavailable',
        items: [
          { activity: 'learn', instructions: [knowledge.suggestion] },
          { activity: 're_answer', instructions: [gap.suggestion] },
          { activity: 'supply_facts', instructions: [details.suggestion] },
          { activity: 'clarify', instructions: [context.suggestion] },
        ],
      },
    ]);
    expect(await pendingActionsByReview(other)).toEqual([]);
    await db
      .update(reviews)
      .set({
        status: 'completed',
        completedAt: new Date(completed!.report.completedAt!.getTime() + 1),
      })
      .where(eq(reviews.id, replacementId));
    expect(await listPendingReviewActions(ctx)).toEqual([]);
    expect((await readCompletedReview(ctx, source.projectId, reserved!.id))?.findings).toHaveLength(
      14,
    );
    // The map keeps links to the exact supporting report even after a newer report was published.
    const map = () => projectSkillMap(ctx, source.projectId, criterion.skillId);
    const gapRecord = (await map())!.selected!;
    expect(gapRecord).toMatchObject({ status: 'gap_found', quote: answers[0] });
    expect(
      verified
        .filter((f) => f.finding?.issueType && f.verdict !== 'withdraw')
        .map((f) => '/projects/' + source.projectId + '/reviews/' + reserved!.id + '#f-' + f.id),
    ).toContain(gapRecord.link?.href);
    await completeLesson(ctx, { projectId: source.projectId, lessonId });
    expect((await map())?.selected).toMatchObject({
      status: 'studied',
      link: {
        href: '/projects/' + source.projectId + '/lessons/' + lessonId + '?step=practice#practice',
      },
    });
    const projectId = source.projectId,
      reportId = reserved!.id;
    const attempt = randomUUID();
    for (const [who, project, question] of [
      [other, projectId, first.id],
      [ctx, randomUUID(), first.id],
      [ctx, projectId, last.id],
    ] as const) {
      await expect(startRetake(who, project, reportId, question, attempt)).rejects.toMatchObject({
        code: 'not_found',
      });
    }
    const fromOriginal = () => startRetake(ctx, projectId, reportId, follow.id, attempt);
    await fromOriginal();
    await fromOriginal();
    await expect(startRetake(ctx, projectId, reportId, first.id, attempt)).rejects.toMatchObject({
      code: 'not_found',
    });
    const retake = await readInterview(ctx, projectId, attempt);
    expect(retake).toMatchObject({
      source: 'retake',
      resumeId,
      state: {
        status: 'awaiting_answer',
        maxFollowUps: 0,
        retake: {
          reviewId: reportId,
          qaItemId: follow.id,
          followUpIndex: 1,
          context: [{ speakerRole: 'interviewer' }, { speakerRole: 'candidate', text: answers[0] }],
        },
      },
    });
    const originalQuestion = detail!.speech.find(
      (s) => s.id === follow.questionUtteranceIds[0],
    )!.text;
    expect(retake!.state.turns).toMatchObject([
      { question: originalQuestion, call: null, material },
    ]);
    const target = { projectId, interviewId: attempt, seq: 1, clipId: randomUUID() };
    const wav = pcmWav(new Float32Array([0, 1, -1]), 16000);
    const uploaded = await uploadAnswerClip(
      ctx,
      target,
      wav.stream(),
      wav.size,
      new MemoryFileStorage(),
    );
    const newAnswer = '我会比较两次执行计划里的实际扫描行数。';
    await expect(
      submitInterviewAnswer(ctx, projectId, attempt, 1, newAnswer, target.clipId),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect((await pollAnswerClip(ctx, target)).status).toBe('ready');
    await submitInterviewAnswer(ctx, projectId, attempt, 1, newAnswer, target.clipId);
    await submitInterviewAnswer(ctx, projectId, attempt, 1, newAnswer, target.clipId);
    const [copied] = await db.select().from(qaItems).where(eq(qaItems.interviewId, attempt));
    expect(copied).toMatchObject({ retakeOfReviewId: reportId, retakeOfQaItemId: follow.id });
    expect(await answerComparison(ctx, projectId, copied!.id)).toBeNull();
    expect((await map())?.selected?.status).toBe('studied');
    const nextFake = new FakeLLM({
      'review.generate': [
        {
          content: JSON.stringify({
            findings: [
              {
                ...proposal,
                claim: '说明了要检查的指标。',
                questionQuote: originalQuestion,
                evidence: [{ utteranceId: copied!.answerUtteranceIds[0], quote: newAnswer }],
              },
            ],
          }),
        },
      ],
      'review.verify': [
        {
          content: JSON.stringify({
            decisions: [
              {
                draftId: 1,
                verdict: 'keep',
                reason: '回答明确指出扫描行数。',
                evidenceCheck: { relation: 'candidate_only' },
              },
            ],
          }),
        },
      ],
    });
    await run(createModelAdapter(nextFake, 'test-model').generateStructured);
    expect(JSON.parse(drafts.at(-1)!)).toMatchObject({
      followUpIndex: 1,
      originalContext: retake!.state.retake!.context,
      answerUtteranceIds: copied!.answerUtteranceIds,
    });
    const [pair] = await reportComparisons(ctx, projectId, reportId);
    expect(pair).toMatchObject({ qaItemId: copied!.id, originalQaId: follow.id });
    const comparison = await answerComparison(ctx, projectId, copied!.id, pair!.reviewId);
    expect(comparison).toMatchObject({
      questionChanged: false,
      rubricChanged: false,
      before: { reportId, answer: answers[1], question: originalQuestion },
      after: { answer: newAnswer, findings: [{ verdict: 'keep' }] },
    });
    expect(await answerComparison(other, projectId, copied!.id)).toBeNull();
    expect(await answerComparison(ctx, projectId, copied!.id, replacementId)).toBeNull();
    expect(await reportComparisons(ctx, projectId, replacementId)).toEqual([]);
    const second = await reviewDetail(ctx, projectId, pair!.reviewId);
    expect(second!.speech.filter((s) => s.audioId)).toMatchObject([
      { text: newAnswer, audioId: uploaded.assetId },
    ]);
    expect((await map())?.selected).toMatchObject({
      status: 'reassessed',
      quote: newAnswer,
      comparisons: [{ reviewId: pair!.reviewId }],
      timeline: expect.arrayContaining([
        expect.objectContaining({
          quote: newAnswer,
          link: expect.objectContaining({
            href: '/projects/' + projectId + '/reviews/' + pair!.reviewId + '#q-' + copied!.id,
          }),
        }),
        expect.objectContaining({ name: '复盘反馈' }),
      ]),
      link: { href: '/projects/' + projectId + '/reviews/' + pair!.reviewId + '#q-' + copied!.id },
    });
    // O1-17: publishing queued one planning job for the report with actions; the planner orders
    // the merged actions and the order stays with this owner.
    const planJobs = await db.select().from(jobs).where(eq(jobs.type, actionPlanJobType));
    expect(planJobs.map((j) => j.payload)).toEqual([{ projectId, reviewId: reportId }]);
    const questions = detail!.questions;
    expect(await reviewActionItems(ctx, projectId, reportId, questions)).toMatchObject({
      ranking: 'pending',
      items: [
        { activity: 'learn', reason: null },
        { activity: 're_answer' },
        { activity: 'supply_facts' },
        { activity: 'clarify' },
      ],
    });
    const planner = registerJobHandlers([
      [actionPlanJobType, createActionPlanHandler(offline.generateStructured)],
    ]);
    expect(await runNextJob(db, 'plan', planner)).toBe(true);
    const [plan] = await db.select().from(actionPlans);
    expect(plan).toMatchObject({
      reviewId: reportId,
      routeVersion: null,
      route: null,
      promptRef: expect.stringMatching(/^planner\.rank_actions@2#/),
      model: 'fake',
    });
    const planned = await reviewActionItems(ctx, projectId, reportId, questions);
    expect(planned.ranking).toBe('planned');
    expect(planned.items.map((i) => [i.key.split(':')[0], i.state])).toEqual([
      ['learn', 'pending'],
      ['re_answer', 'pending'],
      ['supply_facts', 'pending'],
      ['clarify', 'pending'],
    ]);
    expect(planned.items[0]!.reason).toBe('这项不在本次准备路线里，排在路线技能之后。');
    expect((await reviewActionItems(other, projectId, reportId, questions)).ranking).toBe(
      'unavailable',
    );
    // The retake of the follow-up does not close gaps found on the main question.
    expect(
      (await db.select().from(learningTasks)).filter((t) => t.status === 'pending'),
    ).toHaveLength(4);
    // Model the completed report with two judgments under the same skill.
    // A correct retake on one criterion must not resolve the other criterion.
    const anotherCriterion = role.criteria.find(
      (c) =>
        c.skillId === criterion.skillId && c.criterionId !== criterion.criterionId && !c.deprecated,
    )!;
    const learnTask = (await db.select().from(learningTasks)).find(
      (task) => task.activity === 'learn',
    )!;
    const [storedGap] = await db
      .select()
      .from(findingTable)
      .where(eq(findingTable.id, learnTask.originFindingId!));
    await db
      .update(findingTable)
      .set({ finding: { ...storedGap!.finding!, criterionId: anotherCriterion.criterionId } })
      .where(eq(findingTable.id, storedGap!.id));
    const again = randomUUID();
    await startRetake(ctx, projectId, reportId, first.id, again);
    const mainAnswer = '我会说明 EXPLAIN ANALYZE 会实际执行查询，再比较两次的实际行数。';
    await submitInterviewAnswer(ctx, projectId, again, 1, mainAnswer);
    const [rewritten] = await db.select().from(qaItems).where(eq(qaItems.interviewId, again));
    const mainQuestion = detail!.speech.find((u) => u.id === first.questionUtteranceIds[0])!.text;
    await run(
      createModelAdapter(
        new FakeLLM({
          'review.generate': [
            {
              content: JSON.stringify({
                findings: [
                  {
                    ...proposal,
                    claim: '说明了 EXPLAIN ANALYZE 会实际执行查询。',
                    questionQuote: mainQuestion,
                    evidence: [
                      { utteranceId: rewritten!.answerUtteranceIds[0], quote: mainAnswer },
                    ],
                  },
                ],
              }),
            },
          ],
          'review.verify': [
            {
              content: JSON.stringify({
                decisions: [
                  {
                    draftId: 1,
                    verdict: 'keep',
                    reason: '原话说明会实际执行。',
                    evidenceCheck: { relation: 'candidate_only' },
                  },
                ],
              }),
            },
          ],
        }),
        'test-model',
      ).generateStructured,
    );
    const closer = (await latestReportId(ctx, projectId, again))!;
    const closed = await db.select().from(learningTasks);
    expect(await pendingLessonRetake(ctx, projectId, lessonSource)).toMatchObject({
      qaItemId: first.id,
    });
    expect(await lessonRetakeTarget(ctx, projectId, lessonSource)).toMatchObject({
      qaItemId: first.id,
    });
    expect(closed.find((task) => task.id === learnTask.id)).toMatchObject({
      status: 'pending',
      resolvedByReviewId: null,
    });
    expect(
      closed
        .filter((task) => task.id !== learnTask.id)
        .map((task) => [task.status, task.resolvedByReviewId]),
    ).toEqual(Array.from({ length: 3 }, () => ['resolved', closer]));
    expect(
      (await reviewActionItems(ctx, projectId, reportId, questions)).items.map((i) => i.state),
    ).toEqual(['pending', 'resolved', 'resolved', 'resolved']);
    // A positive retake creates no tasks, so it queues no planning job.
    expect(await db.select().from(jobs).where(eq(jobs.type, actionPlanJobType))).toHaveLength(1);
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
      await db
        .update(jobs)
        .set({ state: { reviewProgress: { obsolete: 'private' } } })
        .where(eq(jobs.id, id));
      expect(await runNextJob(db, 'review', handlers)).toBe(true);
      expect(await db.select().from(jobs).where(eq(jobs.id, id))).toMatchObject([
        {
          status: 'failed',
          lastError: code,
          state: expect.not.objectContaining({ reviewProgress: expect.anything() }),
        },
      ]);
    }
    expect(await db.select().from(reviews)).toHaveLength(0);
    expect(await db.select().from(llmCalls).where(eq(llmCalls.relatedType, 'review'))).toHaveLength(
      0,
    );
  },
);

databaseTest(
  'queues a new pinned review when retrying an obsolete prompt version',
  async ({ db }) => {
    const { ctx, source, job } = await archive(db);
    await db
      .update(jobs)
      .set({
        status: 'failed',
        lastError: 'review_version_changed',
        idempotencyKey: 'obsolete-prompt',
      })
      .where(eq(jobs.id, job.id));
    await retryReview(ctx, source.projectId, source.interviewId, source.revisionId);
    const revisions = await db.select().from(jobs).where(eq(jobs.type, reviewJobType));
    expect(revisions).toHaveLength(2);
    expect(revisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: job.id, status: 'failed' }),
        expect.objectContaining({
          status: 'queued',
          payload: expect.objectContaining({ revisionId: source.revisionId }),
        }),
      ]),
    );
  },
);

databaseTest('links a first demonstrated answer to its exact verified finding', async ({ db }) => {
  const { ctx, source, first, answers } = await archive(db);
  const criterion = (await loadRoleConfig('backend')).criteria.find(
    (c) => first.skillIds.includes(c.skillId) && !c.deprecated,
  )!;
  const model = createModelAdapter(
    new FakeLLM({
      'review.generate': [
        {
          content: JSON.stringify({
            findings: [
              {
                skillId: criterion.skillId,
                criterionId: criterion.criterionId,
                issueType: null,
                claim: '说明了先检查输入。',
                evidence: [
                  { utteranceId: first.answerUtteranceIds[0], quote: answers[0]!.slice(0, 7) },
                ],
                passageIds: [],
                suggestion: null,
              },
            ],
          }),
        },
        { content: JSON.stringify({ findings: [] }) },
      ],
      'review.verify': [
        {
          content: JSON.stringify({
            decisions: [{ draftId: 1, verdict: 'keep', reason: '可以从发言定位。' }],
          }),
        },
        { content: JSON.stringify({ decisions: [] }) },
      ],
    }),
    'fake',
  );
  await runNextJob(
    db,
    'review',
    registerJobHandlers([[reviewJobType, createReviewHandler(model.generateStructured)]]),
  );
  const [report] = await db.select().from(reviews);
  const detail = await reviewDetail(ctx, source.projectId, report!.id);
  const entry = detail!.questions[0]!.findings[0]!;
  expect((await projectSkillMap(ctx, source.projectId, criterion.skillId))?.selected).toMatchObject(
    {
      status: 'demonstrated',
      quote: answers[0]!.slice(0, 7),
      link: { href: '/projects/' + source.projectId + '/reviews/' + report!.id + '#f-' + entry.id },
    },
  );
});

databaseTest(
  'reanalyzes owner-scoped post-interview notes and pins their provenance for the next retake',
  async ({ db }) => {
    const { ctx, other, source, first, answers, follow } = await archive(db);
    const { projectId } = source;
    const criterion = (await loadRoleConfig('backend')).criteria.find(
      (c) => first.skillIds.includes(c.skillId) && !c.deprecated,
    )!;
    const example = {
      skillId: criterion.skillId,
      criterionId: criterion.criterionId,
      issueType: 'missing_project_detail',
      claim: '尚未说明自己检查的输入。',
      suggestion: '补充实际检查的内容。',
      evidence: [{ utteranceId: first.answerUtteranceIds[0], quote: answers[0] }],
      passageIds: [],
    };
    const draft = new FakeLLM({
      'review.generate': [
        {
          content: JSON.stringify({
            findings: [
              example,
              { ...example, issueType: 'insufficient_context' },
              { ...example, issueType: null, suggestion: null },
            ],
          }),
        },
        { content: '{"findings":[]}' },
      ],
      'review.verify': [
        {
          content: JSON.stringify({
            decisions: [1, 2, 3].map((draftId) => ({
              draftId,
              verdict: 'keep',
              reason: '可以定位。',
            })),
          }),
        },
        { content: '{"decisions":[]}' },
      ],
    });
    const run = (generate: ReturnType<typeof createModelAdapter>['generateStructured']) =>
      runNextJob(
        db,
        'review',
        registerJobHandlers([[reviewJobType, createReviewHandler(generate)]]),
      );
    await run(createModelAdapter(draft, 'fake').generateStructured);
    const [report] = await db.select().from(reviews);
    const original = (await reviewDetail(ctx, projectId, report!.id))!;
    const [experience, clarify, positive] = original.questions[0]!.findings;
    const target = { projectId, reviewId: report!.id, findingId: experience!.id, id: randomUUID() };
    const text = '我用两个脱敏样本核对了查询参数。';
    for (const wrong of [
      { ...target, projectId: randomUUID() },
      { ...target, reviewId: randomUUID() },
      { ...target, findingId: positive!.id },
    ]) {
      await expect(addSupplement(ctx, wrong, text)).rejects.toMatchObject({ code: 'not_found' });
    }
    await expect(addSupplement(other, target, text)).rejects.toMatchObject({ code: 'not_found' });
    await expect(addSupplement(ctx, target, '  ')).rejects.toMatchObject({ code: 'validation' });
    const jobId = await addSupplement(ctx, target, text);
    expect(await addSupplement(ctx, target, text)).toBe(jobId);
    await expect(addSupplement(ctx, target, '另一条提交')).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(await reportSupplements(other, projectId, report!.id)).toEqual([]);
    expect(await questionSupplements(ctx, projectId, follow.id)).toEqual([]);
    await expect(retrySupplement(other, target)).rejects.toMatchObject({ code: 'not_found' });
    const published = () => reportSupplements(ctx, projectId, report!.id);
    const effects = await db.select().from(skillObservations);
    const invalidQuote = {
      supplementQuote: '这段引文没有出现过',
      interpretation: '说明了核对对象。',
      nextStep: null,
    };
    await db.update(jobs).set({ maxAttempts: 1 }).where(eq(jobs.id, jobId));
    const processNote = (transport: FakeLLM) =>
      runNextJob(
        db,
        'supplement',
        registerJobHandlers([
          [
            supplementJobType,
            createSupplementHandler(createModelAdapter(transport, 'fake').generateStructured),
          ],
        ]),
      );
    await processNote(
      new FakeLLM({ 'review.supplement': [{ content: JSON.stringify(invalidQuote) }] }),
    );
    expect(await published()).toMatchObject([{ status: 'failed', analysis: null, text }]);
    await retrySupplement(ctx, target);
    await processNote(
      new FakeLLM({
        'review.supplement': [
          { content: JSON.stringify({ ...invalidQuote, supplementQuote: '核对了查询参数' }) },
        ],
      }),
    );
    expect(await published()).toMatchObject([
      {
        status: 'succeeded',
        analysis: {
          promptRef: expect.stringContaining('review.supplement@'),
          output: { supplementQuote: '核对了查询参数' },
        },
        kind: 'experience',
      },
    ]);
    expect((await listPendingReviewActions(ctx)).map((t) => t.activity)).toEqual(['clarify']);
    expect(await reviewDetail(ctx, projectId, report!.id)).toEqual(original);
    expect(await db.select().from(skillObservations)).toEqual(effects);
    const attempt = randomUUID();
    await startRetake(ctx, projectId, report!.id, first.id, attempt);
    await addSupplement(
      ctx,
      { ...target, id: randomUUID(), findingId: clarify!.id },
      '这里指的是第二组输入。',
    );
    const pinned = (await readInterview(ctx, projectId, attempt))!.state.retake!.supplements;
    expect(pinned).toEqual([
      { id: target.id, reviewId: report!.id, findingId: experience!.id, kind: 'experience', text },
    ]);
    await submitInterviewAnswer(ctx, projectId, attempt, 1, '我会说明输入样例的差别。');
    const forged = { ...example, evidence: [{ utteranceId: target.id, quote: text }] };
    const retakeModel = createModelAdapter(
      new FakeLLM({
        'review.generate': [{ content: JSON.stringify({ findings: [forged] }) }],
        'review.verify': [
          {
            content: JSON.stringify({
              decisions: [{ draftId: 1, verdict: 'keep', reason: '测试越界引用。' }],
            }),
          },
        ],
      }),
      'fake',
    );
    const materials: string[] = [];
    await run((input) => {
      materials.push(input.messages[0]!.content);
      return retakeModel.generateStructured(input);
    });
    const draftMaterials = JSON.parse(materials[0]!);
    expect(draftMaterials.postInterviewBackground).toMatchObject({
      source: expect.stringContaining('用户事后补充'),
      notes: pinned,
    });
    expect(JSON.parse(materials[1]!).materials.postInterviewBackground).toEqual(
      draftMaterials.postInterviewBackground,
    );
    expect(JSON.stringify(draftMaterials.dialogue)).not.toContain(text);
    const retakeReport = (await latestReportId(ctx, projectId, attempt))!;
    expect((await reviewDetail(ctx, projectId, retakeReport))?.questions[0]).toMatchObject({
      supplements: pinned,
      findings: [{ verdict: 'insufficient_evidence', evidence: [] }],
    });
  },
);

databaseTest(
  'saves verified questions while a slower question is still running',
  async ({ db }) => {
    const { ctx, other, source, first, follow, last } = await archive(db, undefined, true);
    const model = createModelAdapter(new FakeLLM(), 'test-model');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const questions: string[] = [];
    let observed = false;
    const handlers = registerJobHandlers([
      [
        reviewJobType,
        createReviewHandler(async (input) => {
          if (input.purpose === 'review.generate') {
            const [id] = JSON.parse(input.messages[0]!.content).questionUtteranceIds;
            questions.push(id);
            if (id === first.questionUtteranceIds[0]) await gate;
            if (id === last.questionUtteranceIds[0]) {
              try {
                expect(
                  await readReviewPreview(ctx, source.projectId, source.interviewId),
                ).toMatchObject({ total: 3, checked: 1 });
                expect(
                  await readReviewPreview(other, source.projectId, source.interviewId),
                ).toBeNull();
                expect(await latestReportId(ctx, source.projectId, source.interviewId)).toBeNull();
                observed = true;
              } finally {
                release();
              }
            }
          }
          return model.generateStructured(input);
        }),
      ],
    ]);
    const timer = setTimeout(release, 1800);
    try {
      await runNextJob(db, 'review', handlers);
    } finally {
      clearTimeout(timer);
    }
    expect(questions).toEqual([
      first.questionUtteranceIds[0],
      follow.questionUtteranceIds[0],
      last.questionUtteranceIds[0],
    ]);
    expect(observed).toBe(true);
    expect(await readReviewPreview(ctx, source.projectId, source.interviewId)).toBeNull();
  },
);

databaseTest('reviews two questions concurrently and preserves report order', async ({ db }) => {
  const { ctx, source, first, follow, last } = await archive(db);
  const model = createModelAdapter(new FakeLLM(), 'test-model');
  const events: string[] = [];
  await runNextJob(
    db,
    'review',
    registerJobHandlers([
      [
        reviewJobType,
        createReviewHandler(async (input) => {
          if (input.purpose === 'review.generate') {
            const [questionId] = JSON.parse(input.messages[0]!.content).questionUtteranceIds;
            events.push('start ' + questionId);
            const result = await model.generateStructured(input);
            events.push('end ' + questionId);
            return result;
          }
          return model.generateStructured(input);
        }),
      ],
    ]),
  );
  expect(events.slice(0, 2)).toEqual([
    'start ' + first.questionUtteranceIds[0],
    'start ' + follow.questionUtteranceIds[0],
  ]);
  const reportId = (await latestReportId(ctx, source.projectId, source.interviewId))!;
  const report = await readCompletedReview(ctx, source.projectId, reportId);
  expect(report?.items.map(({ item }) => item.qaItemId)).toEqual([first.id, follow.id, last.id]);
});

databaseTest(
  'reviews an HR answer with conversation evidence and excludes technical skill observations',
  async ({ db }) => {
    const { ctx, source, first } = await archive(db);
    const row = (await readInterview(ctx, source.projectId, source.interviewId))!;
    row.state.plan[0]!.contextSkillId = row.state.plan[0]!.skillIds[0];
    row.state.plan[0]!.skillIds = [];
    await db
      .update(interviews)
      .set({ state: row.state })
      .where(eq(interviews.id, source.interviewId));
    await db.update(qaItems).set({ skillIds: [] }).where(eq(qaItems.id, first.id));
    const materials: unknown[] = [];
    const generate = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const handlers = registerJobHandlers([
      [
        reviewJobType,
        createReviewHandler((request) => {
          if (request.purpose === 'review.generate')
            materials.push(JSON.parse(request.messages[0]!.content));
          return generate(request);
        }),
      ],
    ]);
    await runNextJob(db, 'review-context', handlers);
    expect(materials).toContainEqual(
      expect.objectContaining({
        questionUtteranceIds: first.questionUtteranceIds,
        passages: [],
        documents: { resume: null, jobDescription: null },
        criteria: [
          expect.objectContaining({ criterionId: 'backend.interview.response.relevance' }),
          expect.objectContaining({ criterionId: 'backend.interview.response.specificity' }),
        ],
      }),
    );
    const report = await latestReportId(ctx, source.projectId, source.interviewId);
    expect(report).toBeTruthy();
    expect(
      (await db.select().from(skillObservations)).filter(
        (entry) => entry.skillId === 'backend.interview.response',
      ),
    ).toHaveLength(0);
  },
);

databaseTest('keeps the question public-bank version in review and retake', async ({ db }) => {
  const current = publicCards.find((card) => card.id === 'software.explain-vs-measure')!;
  const publicCard = { ...current, version: current.version + 10 };
  const { ctx, source, first, last } = await archive(db, undefined, true, publicCard);
  const run = () =>
    runNextJob(
      db,
      'public-evidence-review',
      registerJobHandlers([
        [
          reviewJobType,
          createReviewHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
        ],
      ]),
    );
  await run();
  const reviewId = (await latestReportId(ctx, source.projectId, source.interviewId))!;
  const saved = await readCompletedReview(ctx, source.projectId, reviewId);
  const { items } = saved!;
  const expected = {
    cardId: 'card.backend.bank-software-explain-vs-measure',
    cardVersion: String(publicCard.version),
    sourceUrl: publicCard.sourceUrl,
    text: publicCard.knowledge + '\n' + publicCard.pitfall,
    pinned: true,
  };
  expect(items.find(({ qa }) => qa.id === first.id)?.item.retrievalSnapshot.hits).toContainEqual(
    expect.objectContaining(expected),
  );
  expect(items.find(({ qa }) => qa.id === last.id)?.item.retrievalSnapshot.hits).not.toContainEqual(
    expect.objectContaining(expected),
  );
  const attemptId = randomUUID();
  await startRetake(ctx, source.projectId, reviewId, first.id, attemptId);
  const attempt = (await readInterview(ctx, source.projectId, attemptId))!;
  expect(attempt.state.plan[0]?.practice).toMatchObject({ format: 'foundation', publicCard });
  await submitInterviewAnswer(
    ctx,
    source.projectId,
    attemptId,
    1,
    '我会用执行和估算的差异作比较。',
  );
  await run();
  const retakeReviewId = (await latestReportId(ctx, source.projectId, attemptId))!;
  const refreshed = await readCompletedReview(ctx, source.projectId, retakeReviewId);
  expect(refreshed?.items[0]?.item.retrievalSnapshot.hits).toContainEqual(
    expect.objectContaining(expected),
  );
});

databaseTest(
  'resumes two interrupted verifications without repeating drafts or material checks',
  async ({ db }) => {
    const { ctx, other, source, first, follow, job } = await archive(db, '绘图前后的两段样本。');
    await db.update(jobs).set({ maxAttempts: 1 }).where(eq(jobs.id, job.id));
    const unverified = {
      claim: '仅供核实的初评',
      skillId: first.skillIds[0],
      criterionId: 'example',
      issueType: null,
      evidence: [],
      passageIds: [],
      suggestion: null,
    };
    const reply = { content: JSON.stringify({ findings: [unverified] }) };
    const { generateStructured } = createModelAdapter(
      new FakeLLM({ 'review.generate': [reply, reply] }),
      'test-model',
    );
    const trace: string[] = [];
    let stop = true;
    const run = () =>
      runNextJob(
        db,
        'review',
        registerJobHandlers([
          [
            reviewJobType,
            createReviewHandler(async (input) => {
              trace.push(input.prompt.id);
              if (stop && input.prompt.id === 'review.verify.product')
                throw new Error('interrupted');
              return generateStructured(input);
            }),
          ],
        ]),
      );
    const current = async () => (await db.select().from(jobs).where(eq(jobs.id, job.id)))[0]!;
    await run();
    const interrupted = await current();
    expect(interrupted.state.reviewProgress).toMatchObject({
      [first.id]: {
        boundary: { output: { observable: [] } },
        draft: { output: { findings: [unverified] } },
      },
      [follow.id]: { draft: { output: { findings: [unverified] } } },
    });
    expect(JSON.stringify(interrupted.state)).not.toContain('合成简历初版');
    expect(await latestReportId(ctx, source.projectId, source.interviewId)).toBeNull();
    expect(await readReviewPreview(ctx, source.projectId, source.interviewId)).toEqual({
      checked: 0,
      total: 3,
      items: [],
    });
    expect(await readReviewPreview(other, source.projectId, source.interviewId)).toBeNull();
    expect(await db.select().from(findingTable)).toHaveLength(0);
    await retryFailedJob(ctx, reviewJobType, job.id);
    trace.length = 0;
    stop = false;
    await run();
    expect(trace).toEqual(['review.verify.product', 'review.verify.product']);
    expect(await latestReportId(ctx, source.projectId, source.interviewId)).toBe(
      interrupted.state.reviewId,
    );
    const final = (await current()).state;
    expect(final).not.toHaveProperty('reviewProgress');
    expect(final.reviewTiming).toMatchObject({
      schedule: 'length',
      historySamples: 0,
      items: expect.arrayContaining([
        expect.objectContaining({
          seq: first.seq,
          resumed: ['boundary', 'draft'],
          boundaryMs: 0,
          draftMs: 0,
          verificationMs: expect.any(Number),
          writeMs: expect.any(Number),
          waitMs: expect.any(Number),
        }),
      ]),
      publishMs: expect.any(Number),
    });
    expect(JSON.stringify(final.reviewTiming)).not.toContain(unverified.claim);
    expect(JSON.stringify(final.reviewTiming)).not.toContain('合成简历');
  },
);

databaseTest(
  'keeps an explicitly open exchange evidence-based and out of skill scores through retake',
  async ({ db }) => {
    const { ctx, source, first, follow } = await archive(db);
    const { projectId, interviewId } = source;
    const { state } = (await readInterview(ctx, projectId, interviewId))!;
    Object.assign(state.turns[0]!, { openQuestion: true, targetCriterionIds: [], reviewScope: [] });
    state.turns[1]!.reviewScope = [];
    await db.update(interviews).set({ state }).where(eq(interviews.id, interviewId));
    const expression = 'backend.interview.response';
    const proposal = {
      skillId: expression,
      criterionId: expression + '.expression',
      issueType: 'unclear_expression',
      claim: '输入的含义还可以说得更清楚。',
      suggestion: '用一句话交代输入是什么。',
      evidence: [{ utteranceId: first.answerUtteranceIds[0], quote: '我会先核对输入。' }],
      passageIds: [],
    };
    const fake = createModelAdapter(
      new FakeLLM({
        'review.generate': [{ content: JSON.stringify({ findings: [proposal] }) }],
        'review.verify': [
          {
            content: JSON.stringify({
              decisions: [{ draftId: 1, verdict: 'keep', reason: '有原话支持。' }],
            }),
          },
        ],
      }),
      'fake',
    ).generateStructured;
    const otherwise = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const inputs: unknown[] = [];
    const handlers = registerJobHandlers([
      [
        reviewJobType,
        createReviewHandler((req) => {
          const payload = JSON.parse(req.messages[0]!.content);
          const materials = payload.materials ?? payload;
          if (req.purpose === 'review.generate') inputs.push(materials);
          return materials.questionUtteranceIds?.[0] === first.questionUtteranceIds[0]
            ? fake(req)
            : otherwise(req);
        }),
      ],
    ]);
    await runNextJob(db, 'open', handlers);
    for (const item of [first, follow]) {
      expect(inputs).toContainEqual(
        expect.objectContaining({
          questionUtteranceIds: item.questionUtteranceIds,
          reviewScopeMode: 'open',
          documents: { resume: null, jobDescription: null },
          passages: [],
          criteria: [expect.objectContaining({ criterionId: expression + '.expression' })],
        }),
      );
    }
    const reportId = (await latestReportId(ctx, projectId, interviewId))!;
    const report = await reviewDetail(ctx, projectId, reportId);
    expect(report?.questions[0]!.findings[0]).toMatchObject({
      verdict: 'keep',
      action: null,
      evidence: [{ quote: '我会先核对输入。' }],
    });
    expect(await db.select().from(learningTasks)).toHaveLength(0);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
    const id = randomUUID();
    await startRetake(ctx, projectId, reportId, first.id, id);
    expect((await readInterview(ctx, projectId, id))?.state.turns[0]).toMatchObject({
      openQuestion: true,
      reviewScope: [],
    });
  },
);

databaseTest(
  'persists coachInsight in review items, exposes coachSummary via reviewDetail, and returns null for legacy reviews and other owners',
  async ({ db }) => {
    const { ctx, other, source, first } = await archive(db);
    const offline = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    await runNextJob(
      db,
      'coach-worker',
      registerJobHandlers([[reviewJobType, createReviewHandler(offline)]]),
    );
    const reportId = (await latestReportId(ctx, source.projectId, source.interviewId))!;
    const detail = await reviewDetail(ctx, source.projectId, reportId);
    expect(detail?.coachSummary).not.toBeNull();
    expect(detail?.coachSummary?.byQuestion[first.id]).toMatchObject({
      qaItemId: first.id,
      barSignal: { targetLevel: 'mid' },
      deliveryCheck: { ownership: expect.stringMatching(/^(clear_i|mixed|mostly_we)$/) },
      strongRewrite: {
        outline: expect.arrayContaining([expect.any(String)]),
        spokenScript: expect.any(String),
        deltaNote: expect.any(String),
      },
    });
    // Cross-user isolation must remain intact.
    expect(await reviewDetail(other, source.projectId, reportId)).toBeNull();

    // Legacy v1.0.0 reviews without coachInsight gracefully return coachSummary: null.
    const { reviewItems } = await import('../db/schema');
    await db.update(reviewItems).set({ calls: [] }).where(eq(reviewItems.reviewId, reportId));
    const legacyDetail = await reviewDetail(ctx, source.projectId, reportId);
    expect(legacyDetail?.coachSummary).toBeNull();
  },
);

databaseTest(
  'runs createV2ReviewHandler in 1 unified call per question and persists findings + coachSummary',
  async ({ db }) => {
    const { ctx, other, source, first } = await archive(db);
    const llm = new FakeLLM();
    const complete = vi.spyOn(llm, 'complete');
    const offline = createModelAdapter(llm, 'fake').generateStructured;
    await runNextJob(
      db,
      'v2-review-worker',
      registerJobHandlers([[reviewJobType, createV2ReviewHandler(offline)]]),
    );
    expect(complete.mock.calls.every(([req]) => req.purpose === 'review.product')).toBe(true);
    const reportId = (await latestReportId(ctx, source.projectId, source.interviewId))!;
    const detail = await reviewDetail(ctx, source.projectId, reportId);
    expect(detail?.questions.find((q) => q.id === first.id)?.findings.length).toBeGreaterThan(0);
    expect(detail?.coachSummary?.byQuestion[first.id]).toMatchObject({
      qaItemId: first.id,
      barSignal: { verdict: 'borderline', targetLevel: 'mid' },
    });
    expect(await reviewDetail(other, source.projectId, reportId)).toBeNull();
  },
);
