import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { insertInterview, readInterview } from '../db/repositories/interviews';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import type { InterviewState } from '../domain/interview-state';
import { acknowledgeQuestionPresentation } from './interview-presentation';
import { createProject } from './projects';

databaseTest(
  'credits first presentation once, with a cap, in the current owner and turn',
  async ({ db }) => {
    const [owner, outsider] = await db
      .insert(users)
      .values([
        { email: 'owner@example.test', displayName: 'Owner' },
        { email: 'outsider@example.test', displayName: 'Outsider' },
      ])
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '面试计时',
      roleId: 'backend',
    });
    const publishedAt = '2026-12-22T12:00:00.000Z';
    const publishedMs = Date.parse(publishedAt);
    const state: InterviewState = {
      status: 'awaiting_answer',
      session: { round: 'combined', minutes: 30 },
      mainIndex: 0,
      followUpIndex: 0,
      maxFollowUps: 2,
      roleId: 'backend',
      roleVersion: '1',
      questionsVersion: '1',
      rubricVersion: '1',
      plan: [{ focus: '项目经历', skillIds: [] }],
      turns: [
        {
          seq: 1,
          parentSeq: null,
          mainIndex: 0,
          followUpIndex: 0,
          call: null,
          question: '你当时负责哪一步？',
          basis: null,
          questionTemplateId: null,
          targetCriterionIds: [],
          answer: null,
          decision: null,
          publishedAt,
          presentedAt: publishedAt,
        },
      ],
    };

    const interviewId = randomUUID();
    const saved = await insertInterview(ctx, { id: interviewId, projectId, state });
    const input = { interviewId, projectId, seq: 1 };
    const late = () => publishedMs + 60_000;
    expect(
      await acknowledgeQuestionPresentation({ ...ctx, ownerId: outsider!.id }, input, late),
    ).toBeNull();
    expect(await acknowledgeQuestionPresentation(ctx, { ...input, seq: 2 }, late)).toBeNull();
    expect(await acknowledgeQuestionPresentation(ctx, input, late)).toEqual({
      asOfMs: late(),
      presentedAt: '2026-12-22T12:00:10.000Z',
    });
    expect(await acknowledgeQuestionPresentation(ctx, input, () => late() + 2_000)).toEqual({
      asOfMs: late() + 2_000,
      presentedAt: '2026-12-22T12:00:10.000Z',
    });
    const row = await readInterview(ctx, projectId, interviewId);
    expect(row?.version).toBe(saved!.version + 1);
    expect(row?.state.turns[0]?.acknowledgedAt).toBe('2026-12-22T12:01:00.000Z');

    const immediateId = randomUUID();
    await insertInterview(ctx, { id: immediateId, projectId, state });
    expect(
      await acknowledgeQuestionPresentation(
        ctx,
        { ...input, interviewId: immediateId },
        () => publishedMs + 2_000,
      ),
    ).toMatchObject({ presentedAt: '2026-12-22T12:00:02.000Z' });

    const legacyId = randomUUID();
    await insertInterview(ctx, {
      id: legacyId,
      projectId,
      state: { ...state, turns: [{ ...state.turns[0]!, publishedAt: undefined }] },
    });
    expect(
      await acknowledgeQuestionPresentation(ctx, { ...input, interviewId: legacyId }, late),
    ).toBeNull();
  },
);
