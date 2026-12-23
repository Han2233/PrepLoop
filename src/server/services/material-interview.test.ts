import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { readInterview, latestReportId } from '../db/repositories/interviews';
import { databaseTest } from '../db/testing/database-test';
import { jobs, users } from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { saveInterviewSettings } from './account';
import { createInterviewHandler } from './interview-job';
import { interviewJobType, submitInterviewAnswer } from './interviews';
import { materialInterviewQuestions, startMaterialInterview } from './material-interview';
import {
  createMaterialHandler,
  importMaterial,
  materialDetail,
  materialJobType,
  retryMaterial,
  updateMaterial,
} from './personal-materials';
import { createProject } from './projects';
import { startRetake } from './retakes';
import { reviewDetail } from './review-detail';
import { createReviewHandler } from './review-job';
import { growthJobType } from './practice-growth';
import { resolveLesson } from './lessons';
import type { ReviewerMaterials } from '../agents/reviewer/schema';
import { reviewJobType } from './reviews';

databaseTest(
  'a private material interview freezes only approved questions in original order and can be reviewed and retaken',
  async ({ db }) => {
    const [owner, outsider] = await db
      .insert(users)
      .values([
        { email: 'material-owner@example.test', displayName: 'Owner' },
        { email: 'material-outsider@example.test', displayName: 'Outsider' },
      ])
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const other = { db, ownerId: outsider!.id };
    const projectId = randomUUID();
    const secondProject = randomUUID();
    const foreignProject = randomUUID();
    for (const [account, id] of [
      [ctx, projectId],
      [ctx, secondProject],
      [other, foreignProject],
    ] as const)
      await createProject(account, id, { title: '原文试题', roleId: 'backend' });
    await saveInterviewSettings(ctx, { mainQuestionCount: 1, maxFollowUps: 1 });

    const q1 = 'MySQL 联合索引为什么按列顺序区分查找？';
    const q2 = '在什么条件下应重试事务？';
    const quote1 = '1. 问：' + q1;
    const quote2 = '2. 问：' + q2;
    const author = '作者答案：不加判断直接重试。';
    const mixed = '3. 如何绕过一次失败？答：这是作者自己的回答。';
    const raw = ['测试面经', quote1, author, quote2, mixed].join('\n');
    const materialId = await importMaterial(ctx, raw);
    const extracted = new FakeLLM({
      'planner.organize_material': [
        {
          content: JSON.stringify({
            items: [
              { kind: 'question', quote: quote2, family: '事务重试', focus: q2, keywords: [] },
              {
                kind: 'recollection',
                quote: author,
                family: '作者笔记',
                focus: '作者的回答',
                keywords: [],
              },
              { kind: 'question', quote: quote1, family: '联合索引', focus: q1, keywords: [] },
              {
                kind: 'question',
                quote: mixed,
                family: '混入作者回答',
                focus: '失败复盘',
                keywords: [],
              },
            ],
          }),
        },
      ],
    });
    const messages = createModelAdapter(extracted, 'fake').generateStructured;
    await runNextJob(
      db,
      'material',
      registerJobHandlers([[materialJobType, createMaterialHandler(messages)]]),
    );
    const detail = (await materialDetail(ctx, materialId))!;
    const [first, second] = detail.items.filter((item) => item.kind === 'question');
    const authorItem = detail.items.find((item) => item.kind === 'recollection')!;
    const mixedItem = detail.items.find((item) => item.quote === mixed)!;
    expect(
      (await materialInterviewQuestions(ctx, projectId, materialId))?.questions.map((q) => q.text),
    ).toEqual([q1, q2]);
    expect(await materialInterviewQuestions(other, foreignProject, materialId)).toBeNull();

    await updateMaterial(ctx, materialId, true, projectId);
    await expect(retryMaterial(ctx, materialId, secondProject)).rejects.toMatchObject({
      code: 'not_found',
    });
    const input = {
      projectId,
      interviewId: randomUUID(),
      materialId,
      itemIds: [second!.id, first!.id],
    };
    await expect(
      startMaterialInterview(other, { ...input, projectId: foreignProject }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(startMaterialInterview(other, input)).rejects.toMatchObject({
      code: 'project_not_found',
    });
    await expect(
      startMaterialInterview(ctx, { ...input, projectId: secondProject }),
    ).rejects.toMatchObject({ code: 'not_found' });
    for (const itemId of [authorItem.id, mixedItem.id])
      await expect(
        startMaterialInterview(ctx, { ...input, itemIds: [itemId] }),
      ).rejects.toMatchObject({ code: 'not_found' });

    await startMaterialInterview(ctx, input);
    await startMaterialInterview(ctx, input);
    const before = (await readInterview(ctx, projectId, input.interviewId))!;
    expect(before.state.turns[0]!.question).toBe(q1);
    expect(before.state.plan[0]?.practice?.publicCard?.id).toBe('software.compound-index');
    expect(before.state.plan[1]?.practice?.publicCard).toBeUndefined();
    expect(before.state.session?.minutes).toBeUndefined();
    expect(before.state.plan.map((p) => p.materialQuestion?.text)).toEqual([q1, q2]);
    expect(JSON.stringify(before.state)).not.toContain(author);
    await updateMaterial(ctx, materialId, false, projectId);
    await expect(
      startMaterialInterview(ctx, { ...input, interviewId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'not_found' });

    const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const followUp = '只按索引的后两列筛选时，能从树上直接定位结果吗？';
    const interviewer = createModelAdapter(
      new FakeLLM({
        'interview.follow_up': [
          {
            content: JSON.stringify({
              decision: 'follow_up',
              question: followUp,
              answerQuote: '列顺序完全不起作用',
              probeReason: { kind: 'unsupported_claim', assertedQuote: '列顺序完全不起作用' },
              targetCriterionIds: [],
              rationale: '核对候选人明确提出的结论。',
            }),
          },
          {
            content: JSON.stringify({
              decision: 'next_question',
              targetCriterionIds: [],
              rationale: '回答已足够。',
            }),
          },
        ],
      }),
      'fake',
    ).generateStructured;
    const steps = registerJobHandlers([[interviewJobType, createInterviewHandler(interviewer)]]);
    await submitInterviewAnswer(
      ctx,
      projectId,
      input.interviewId,
      1,
      'MySQL 联合索引的列顺序完全不起作用。',
    );
    await runNextJob(db, 'interview', steps);
    const withFollowUp = (await readInterview(ctx, projectId, input.interviewId))!;
    expect(withFollowUp.state.turns[1]).toMatchObject({ question: followUp, parentSeq: 1 });
    await submitInterviewAnswer(ctx, projectId, input.interviewId, 2, '此处没有前导列的条件。');
    await runNextJob(db, 'interview', steps);
    await runNextJob(db, 'interview', steps);
    const active = (await readInterview(ctx, projectId, input.interviewId))!;
    expect(active.state.turns[2]!.question).toBe(q2);
    expect(active.state.turns.filter((t) => t.parentSeq === null).map((t) => t.call)).toEqual([
      null,
      null,
    ]);
    await submitInterviewAnswer(
      ctx,
      projectId,
      input.interviewId,
      3,
      '先区分瞬时错误和业务验证失败。',
    );
    await runNextJob(db, 'interview', steps);
    expect((await readInterview(ctx, projectId, input.interviewId))?.status).toBe('completed');
    const growthJobs = await db.select().from(jobs).where(eq(jobs.type, growthJobType));
    expect(growthJobs).toHaveLength(0);

    const reviewSteps = registerJobHandlers([
      [
        reviewJobType,
        createReviewHandler(async (input) => {
          if (input.purpose === 'review.generate') {
            const source: ReviewerMaterials = JSON.parse(input.messages[0]!.content);
            const utterance = source.dialogue.find(
              (turn) =>
                source.answerUtteranceIds.includes(turn.utteranceId) &&
                turn.text === 'MySQL 联合索引的列顺序完全不起作用。',
            );
            if (utterance) {
              const { skillId, criterionId } = source.criteria[0]!;
              expect(source.passages.length).toBeGreaterThan(0);
              return createModelAdapter(
                new FakeLLM({
                  'review.generate': [
                    {
                      content: JSON.stringify({
                        findings: [
                          {
                            skillId,
                            criterionId,
                            issueType: 'knowledge_gap',
                            claim: '回答误判联合索引列顺序的作用。',
                            mistakenQuote: utterance.text,
                            evidence: [
                              { utteranceId: utterance.utteranceId, quote: utterance.text },
                            ],
                            passageIds: [source.passages[0]!.passageId],
                            suggestion: '复习如何用联合索引的前导列缩小扫描范围。',
                          },
                        ],
                      }),
                    },
                  ],
                }),
                'fake',
              ).generateStructured(input);
            }
          }
          if (input.purpose === 'review.verify') {
            const { drafts } = JSON.parse(input.messages[0]!.content) as { drafts: unknown[] };
            if (drafts.length)
              return createModelAdapter(
                new FakeLLM({
                  'review.verify': [
                    {
                      content: JSON.stringify({
                        decisions: [
                          {
                            draftId: 1,
                            verdict: 'keep',
                            reason: '原话明确否认了列顺序的作用。',
                          },
                        ],
                      }),
                    },
                  ],
                }),
                'fake',
              ).generateStructured(input);
          }
          return model(input);
        }),
      ],
    ]);
    await runNextJob(db, 'review', reviewSteps);
    const reportId = (await latestReportId(ctx, projectId, input.interviewId))!;
    const report = (await reviewDetail(ctx, projectId, reportId))!;
    expect(report.questions).toHaveLength(3);
    expect(
      report.questions.every((question) => question.answered && question.criteria?.length === 2),
    ).toBe(true);
    expect(await reviewDetail(other, projectId, reportId)).toBeNull();
    const finding = report.questions[0]!.findings.find((row) => row.issueType === 'knowledge_gap');
    expect(finding?.action?.type).toBe('learn');
    await expect(
      resolveLesson(ctx, projectId, {
        kind: 'finding',
        reviewId: reportId,
        findingId: finding!.id,
      }),
    ).resolves.toMatchObject({
      input: {
        materials: {
          feedback: { question: q1 },
          teachingBasis: { reference: { id: 'software.compound-index' } },
        },
      },
    });

    const retakeId = randomUUID();
    await startRetake(ctx, projectId, reportId, report.questions[2]!.id, retakeId);
    const retake = (await readInterview(ctx, projectId, retakeId))!;
    expect(retake.state.turns[0]!.question).toBe(q2);
    expect(retake.state.plan[0]?.skillIds).toEqual(active.state.plan[1]?.skillIds);
    await submitInterviewAnswer(
      ctx,
      projectId,
      retakeId,
      1,
      '死锁失败时，可以限制次数重试整个事务，并照顾幂等性。',
    );
    await runNextJob(db, 'review', reviewSteps);
    expect(await latestReportId(ctx, projectId, retakeId)).toBeTruthy();
  },
);
