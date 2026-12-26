import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import * as env from '../env';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { databaseTest } from '../db/testing/database-test';
import type { AppDatabase } from '../db/client';
import {
  jobs,
  users,
  reviews,
  findings,
  utterances,
  learningTasks,
  skillObservations,
  reviewItems,
} from '../db/schema';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createInterviewHandler } from './interview-job';
import {
  startInterview,
  submitInterviewAnswer,
  finishInterview,
  interviewJobType,
  interviewView,
} from './interviews';
import { createProject } from './projects';
import { createReviewHandler } from './review-job';
import { reviewJobType, readReviewPreview } from './reviews';
import {
  createReviewAdvanceHandler,
  reviewAdvanceType,
  cancelReviewAdvance,
} from './review-advance';

databaseTest.afterEach(() => {
  vi.restoreAllMocks();
});
async function setup(db: AppDatabase, optIn = true, enabled = true) {
  vi.spyOn(env, 'getEnv').mockReturnValue(
    env.parseEnv({ REVIEW_ADVANCE_ENABLED: enabled ? 'true' : 'false' }),
  );
  const [mine, theirs] = await db
    .insert(users)
    .values(
      ['a', 'b'].map((displayName) => ({ displayName, email: displayName + '@example.test' })),
    )
    .returning({ ownerId: users.id });
  const ctx = { db, ...mine! },
    other = { db, ...theirs! };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '预核对测试',
    roleId: 'backend',
  });
  const interviewId = '00000000-3590-465c-8394-a32bd309b726';
  await startInterview(ctx, projectId, interviewId, {
    session: { round: 'professional' },
    advanceReview: optIn,
  });
  const model = createModelAdapter(new FakeLLM(), 'fake');
  const step = () =>
    runNextJob(
      db,
      'step',
      registerJobHandlers([[interviewJobType, createInterviewHandler(model.generateStructured)]]),
    );
  const calls: string[] = [];
  const generate: typeof model.generateStructured = (input) => {
    calls.push(input.purpose);
    return model.generateStructured(input);
  };
  const advance = (override = generate) =>
    runNextJob(
      db,
      'early',
      registerJobHandlers([[reviewAdvanceType, createReviewAdvanceHandler(override)]]),
    );
  const final = () =>
    runNextJob(db, 'final', registerJobHandlers([[reviewJobType, createReviewHandler(generate)]]));
  const finish = () => finishInterview(ctx, projectId, interviewId);
  await step();
  const answer = () =>
    submitInterviewAnswer(ctx, projectId, interviewId, 1, '我会先核对输入，再看实际执行计划。');
  await answer();
  return {
    ctx,
    other,
    projectId,
    interviewId,
    advance,
    final,
    finish,
    calls,
    answer,
    step,
    generate,
  };
}

databaseTest(
  'runs a private check only after opt-in, rebinds exactly once and publishes through normal review',
  async ({ db }) => {
    const { ctx, other, projectId, interviewId, advance, finish, final, calls, answer } =
      await setup(db);
    await answer();
    expect((await interviewView(ctx, projectId, interviewId))?.advanceReview).toBe(true);
    await cancelReviewAdvance(other, projectId, interviewId);
    expect(await advance()).toBe(true);
    expect(await advance()).toBe(false);
    expect(calls).toContain('review.verify');
    const count = calls.length;
    expect(await db.select().from(reviews)).toHaveLength(0);
    expect(await db.select().from(findings)).toHaveLength(0);
    expect(await db.select().from(learningTasks)).toHaveLength(0);
    expect(await db.select().from(skillObservations)).toHaveLength(0);
    expect(await readReviewPreview(ctx, projectId, interviewId)).toBeNull();
    await finish();
    expect(await final()).toBe(true);
    expect(calls).toHaveLength(count);
    expect(await db.select().from(reviews)).toMatchObject([{ status: 'completed' }]);
    expect(await db.select().from(reviewItems)).toHaveLength(1);
    const rows = await db.select().from(jobs).where(eq(jobs.type, reviewAdvanceType));
    expect(rows.every((r) => !r.state.stages)).toBe(true);
    expect(rows.find((r) => r.payload.seq === 1)).toMatchObject({
      status: 'succeeded',
      step: 'consumed',
    });
    const [report] = await db.select().from(jobs).where(eq(jobs.type, reviewJobType));
    expect(report?.state.reviewTiming).toMatchObject({
      items: [{ advanced: true, advanceMs: expect.any(Number) }],
    });
  },
);
databaseTest('no opt-in means no advance billing', async ({ db }) => {
  const { advance, calls } = await setup(db, false);
  expect(await advance()).toBe(false);
  expect(calls).toHaveLength(0);
});
databaseTest('changed answer or transcript cannot reuse an advance verdict', async ({ db }) => {
  const { advance, finish, final, calls } = await setup(db);
  await advance();
  await finish();
  await db
    .update(utterances)
    .set({ text: '这是另一份回答。' })
    .where(eq(utterances.speakerRole, 'candidate'));
  const count = calls.length;
  await final();
  expect(calls.length).toBeGreaterThan(count);
  expect(await db.select().from(reviews)).toMatchObject([{ status: 'completed' }]);
});
databaseTest(
  'owner can revoke checks before handoff, removing private snapshots',
  async ({ db }) => {
    const { ctx, projectId, interviewId, advance, finish, final, calls } = await setup(db);
    await advance();
    await cancelReviewAdvance(ctx, projectId, interviewId);
    expect((await interviewView(ctx, projectId, interviewId))?.advanceReview).toBe(false);
    const rows = await db.select().from(jobs).where(eq(jobs.type, reviewAdvanceType));
    expect(rows.every((r) => !r.state.stages)).toBe(true);
    const count = calls.length;
    await finish();
    await final();
    expect(calls.length).toBeGreaterThan(count);
  },
);
databaseTest(
  'expires unused checks even when the interview was never submitted',
  async ({ db }) => {
    const { advance } = await setup(db);
    await advance();
    await db
      .update(jobs)
      .set({ runAfter: sql`statement_timestamp()` })
      .where(eq(jobs.type, reviewAdvanceType));
    expect(await advance()).toBe(true);
    expect(
      (await db.select().from(jobs).where(eq(jobs.type, reviewAdvanceType))).every(
        (r) => !r.state.stages,
      ),
    ).toBe(true);
  },
);
databaseTest('deployment flag overrides opt-in', async ({ db }) => {
  const { advance, calls } = await setup(db, true, false);
  expect(await advance()).toBe(false);
  expect(calls).toHaveLength(0);
});
databaseTest(
  'explicit evidence is rebound to the committed answer, including verifier replacements',
  async ({ db }) => {
    const { advance, finish, final, calls, generate } = await setup(db);
    await advance((input) => {
      const request = JSON.parse(input.messages[0]!.content);
      if (input.purpose === 'review.generate') {
        const { criterionId, skillId } = request.criteria[0];
        const proposal = {
          criterionId,
          skillId,
          claim: '提到检查输入。',
          evidence: [{ utteranceId: request.answerUtteranceIds[0], quote: '核对输入' }],
          issueType: null,
          suggestion: null,
          passageIds: [],
        };
        return createModelAdapter(
          new FakeLLM({
            'review.generate': [{ content: JSON.stringify({ findings: [proposal] }) }],
          }),
          'fake',
        ).generateStructured(input);
      }
      if (request.drafts) {
        const replacement = {
          ...request.drafts[0].proposal,
          claim: '说明了检查输入和执行计划的顺序。',
        };
        const decisions = [{ draftId: 1, verdict: 'revise', reason: '补全原话。', replacement }];
        return createModelAdapter(
          new FakeLLM({ 'review.verify': [{ content: JSON.stringify({ decisions }) }] }),
          'fake',
        ).generateStructured(input);
      }
      return generate(input);
    });
    const count = calls.length;
    await finish();
    await final();
    expect(calls).toHaveLength(count);
    const [target] = await db
      .select()
      .from(utterances)
      .where(eq(utterances.speakerRole, 'candidate'));
    const rows = await db.select().from(findings);
    expect(rows).toHaveLength(2);
    for (const record of rows)
      expect(record.finding?.evidence).toMatchObject([
        {
          utteranceId: target!.id,
          revisionId: target!.revisionId,
          quote: '核对输入',
          charStart: 3,
          charEnd: 7,
        },
      ]);
    expect(rows.find((r) => r.stage === 'verified')?.verdict).toBe('revise');
  },
);
databaseTest('a failed advance never blocks the ordinary full review', async ({ db }) => {
  const { advance, finish, final, calls } = await setup(db);
  await advance(async () => {
    throw Error('simulated provider failure');
  });
  expect(
    (await db.select().from(jobs).where(eq(jobs.type, reviewAdvanceType))).some(
      (r) => r.status === 'failed',
    ),
  ).toBe(true);
  await finish();
  await final();
  expect(calls).toContain('review.verify');
  expect(await db.select().from(reviews)).toMatchObject([{ status: 'completed' }]);
});
databaseTest(
  'submit during an in-flight check joins that work without paying for a duplicate',
  async ({ db }) => {
    const { advance, finish, final, calls, generate } = await setup(db);
    const entered = Promise.withResolvers<void>(),
      resume = Promise.withResolvers<void>();
    const checking = advance(async (input) => {
      entered.resolve();
      await resume.promise;
      return generate(input);
    });
    await entered.promise;
    await finish();
    const publish = final();
    await vi.waitFor(async () => expect(await db.select().from(reviews)).toHaveLength(1));
    resume.resolve();
    await Promise.all([checking, publish]);
    expect(calls.filter((call) => call === 'review.generate')).toHaveLength(1);
    expect(await db.select().from(reviews)).toMatchObject([{ status: 'completed' }]);
  },
);

databaseTest(
  'handoff resumes a validated draft after interrupted verification but never publishes it on its own',
  async ({ db }) => {
    const { advance, finish, final, calls, generate } = await setup(db);
    await advance(async (input) => {
      if (JSON.parse(input.messages[0]!.content).drafts)
        throw new Error('Interrupted before verification.');
      return generate(input);
    });
    expect(calls).toContain('review.generate');
    expect(await db.select().from(findings)).toHaveLength(0);
    expect(await db.select().from(reviewItems)).toHaveLength(0);
    const count = calls.length;
    await finish();
    await final();
    expect(calls.slice(count)).toEqual(['review.verify']);
    const [report] = await db.select().from(jobs).where(eq(jobs.type, reviewJobType));
    expect(report?.state.reviewTiming).toMatchObject({
      items: [
        { advanced: false, advancePartial: true, resumed: expect.arrayContaining(['draft']) },
      ],
    });
    expect(await db.select().from(reviews)).toMatchObject([{ status: 'completed' }]);
    expect(
      (await db.select().from(jobs).where(eq(jobs.type, reviewAdvanceType))).every(
        (r) => !r.state.stages,
      ),
    ).toBe(true);
  },
);
