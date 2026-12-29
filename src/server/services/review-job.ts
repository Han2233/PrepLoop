import { scheduleReview, type ReviewDispatch } from '../domain/review-schedule';
import { nowMs, reviewDispatch, trackItem, type ReviewItemTime } from './review-timing';
import { prepareReviewItem, reviewUsesInterviewContext } from './review-item';
import { takeReviewAdvance, cancelReviewAdvance, reviewAdvanceActive } from './review-advance';
import { materialForTurn } from '../domain/interview-material';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { questionCoachInsightSchema, type RubricScore } from '../../lib/review-coach';
import { productReviewPromptRefs } from '../agents/reviewer';
import { v2ProductReviewPromptRef } from '../agents/reviewer/product';
import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import { readProjectRole } from './project-role';
import { readDocument } from '../db/repositories/project-documents';
import {
  readReviewArchive,
  reserveReview,
  savedReviewItems,
  saveReviewItem,
} from '../db/repositories/reviews';
import {
  findings,
  learningTasks,
  qaItems,
  reviewItems,
  reviews,
  skillObservations,
  utterances,
} from '../db/schema';
import { buildDemonstratedObservation, locateAnswerEvidence } from '../domain/skill-status';
import { JobFailure, type JobData } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { getEnv } from '../env';
import { readDeepSeekKeySuffix } from '../db/repositories/deepseek-keys';
import { runReview, type ReviewResult } from '../pipelines/review';
import {
  runProductReview,
  type ProductReviewPriorAttempt,
  type ProductReviewResult,
} from '../pipelines/review/product-review';
import type { ServiceContext } from './context';
import { queueActionPlan } from './action-plans';
import { reviewKey, reviewPayload, matchingPromptRefs } from './reviews';

type Archive = NonNullable<Awaited<ReturnType<typeof readReviewArchive>>>;
type Item = Archive['items'][number];

/** Publish all downstream effects and the completed report together in the caller's transaction. */
async function publishReview({ db, ownerId }: ServiceContext, reviewId: string, archive: Archive) {
  const { projectId } = archive.interview;
  const [won] = await db
    .update(reviews)
    .set({ status: 'completed', completedAt: new Date() })
    .where(
      and(
        eq(reviews.ownerId, ownerId),
        eq(reviews.projectId, projectId),
        eq(reviews.id, reviewId),
        eq(reviews.status, 'generating'),
      ),
    )
    .returning({ id: reviews.id });
  if (!won) return;
  const verified = await db
    .select()
    .from(findings)
    .where(
      and(
        eq(findings.ownerId, ownerId),
        eq(findings.reviewId, reviewId),
        eq(findings.stage, 'verified'),
      ),
    );
  const observations: (typeof skillObservations.$inferInsert)[] = [];
  const tasks: (typeof learningTasks.$inferInsert)[] = [];
  for (const row of verified) {
    const { finding, verdict, nextAction } = row;
    if (!finding || (verdict !== 'keep' && verdict !== 'revise')) continue;
    const qa = archive.items.find((q) => q.id === row.qaItemId)!;
    const turn =
      archive.kind === 'mock' || archive.kind === 'retake'
        ? archive.interview.state.turns.find((t) => t.seq === qa.seq)
        : undefined;
    if (
      turn?.hintLevel ||
      reviewUsesInterviewContext(archive, qa) ||
      finding.skillId === archive.interview.state.roleId + '.interview.response'
    )
      continue;
    const span = finding.evidence.find((e) => qa.answerUtteranceIds.includes(e.utteranceId));
    const utterance = archive.speech.find((u) => u.id === span?.utteranceId);
    if (!span || !utterance) throw new Error('Missing target answer evidence.');
    const { revisionId, utteranceId, charStart, charEnd, quote } = span;
    const evidence = { revisionId, utteranceId, charStart, charEnd, quote };
    const stamp = turn?.answeredAt;
    const common = {
      ownerId,
      projectId,
      skillId: finding.skillId,
      answeredAt: stamp ? new Date(stamp) : null,
    };
    if (qa.retakeOfQaItemId && stamp && finding.issueType !== 'insufficient_context') {
      const answerEvidence = locateAnswerEvidence(utterance, evidence);
      if (!answerEvidence) throw new Error('Invalid retake answer evidence.');
      observations.push({
        ...common,
        kind: 'retake_reviewed',
        sourceType: 'review',
        sourceId: reviewId,
        summary: finding.claim,
        verdict,
        answerEvidence,
      });
    }
    if (finding.issueType === null) {
      const positive = buildDemonstratedObservation(utterance, {
        skillId: finding.skillId,
        verdict,
        summary: finding.claim,
        evidence,
      });
      if (!positive) throw new Error('Invalid demonstrated answer.');
      observations.push({ ...common, ...positive });
    } else {
      const answerEvidence = locateAnswerEvidence(utterance, evidence);
      if (!answerEvidence || !nextAction) throw new Error('Invalid verified finding.');
      observations.push({
        ...common,
        kind: 'finding',
        sourceType: 'finding',
        sourceId: row.id,
        summary: finding.claim,
        verdict,
        issueType: finding.issueType,
        answerEvidence,
      });
      tasks.push({
        ownerId,
        projectId,
        skillId: finding.skillId,
        origin: 'finding',
        originFindingId: row.id,
        activity: nextAction.type,
        instruction: nextAction.instruction,
      });
    }
  }
  if (tasks.length) await db.insert(learningTasks).values(tasks);
  if (observations.length)
    await db.insert(skillObservations).values(observations).onConflictDoNothing();
  await resolveRetakeTasks({ db, ownerId }, reviewId, archive, verified);
  if (tasks.length) await queueActionPlan({ db, ownerId }, projectId, reviewId);
}

/**
 * A retake that shows a skill again with nothing left to work on closes the open tasks for that
 * skill on the original question and on earlier retakes of it (O1-17). The tasks keep which
 * review closed them; the findings and reports themselves never change.
 */
async function resolveRetakeTasks(
  { db, ownerId }: ServiceContext,
  reviewId: string,
  archive: Archive,
  verified: (typeof findings.$inferSelect)[],
) {
  for (const qa of archive.items) {
    const original = qa.retakeOfQaItemId;
    if (!original) continue;
    const current = verified.flatMap((row) => {
      const finding = row.finding;
      if (!finding?.criterionId || row.qaItemId !== qa.id || !row.verdict) return [];
      if (row.verdict !== 'keep' && row.verdict !== 'revise') return [];
      const hasAnswerQuote = finding.evidence.some(
        ({ revisionId, utteranceId, charStart, charEnd, quote }) =>
          qa.answerUtteranceIds.includes(utteranceId) &&
          archive.speech.some(
            (utterance) =>
              utterance.id === utteranceId &&
              locateAnswerEvidence(utterance, {
                revisionId,
                utteranceId,
                charStart,
                charEnd,
                quote,
              }),
          ),
      );
      return hasAnswerQuote ? [finding] : [];
    });
    const accepted = current.filter(
      (f) =>
        f.issueType === null &&
        !current.some(
          (other) =>
            other.skillId === f.skillId &&
            other.criterionId === f.criterionId &&
            other.issueType !== null,
        ),
    );
    if (!accepted.length) continue;
    const sameQuestion = db
      .select({ id: qaItems.id })
      .from(qaItems)
      .where(
        and(
          eq(qaItems.ownerId, ownerId),
          or(eq(qaItems.id, original), eq(qaItems.retakeOfQaItemId, original)),
        ),
      );
    const origins = await db
      .select({ id: findings.id, finding: findings.finding })
      .from(findings)
      .where(
        and(
          eq(findings.ownerId, ownerId),
          eq(findings.stage, 'verified'),
          ne(findings.reviewId, reviewId),
          inArray(findings.qaItemId, sameQuestion),
          inArray(findings.verdict, ['keep', 'revise']),
        ),
      );
    const matched = origins
      .filter(
        ({ finding }) =>
          finding?.issueType &&
          accepted.some(
            (after) =>
              after.skillId === finding.skillId && after.criterionId === finding.criterionId,
          ),
      )
      .map(({ id }) => id);
    if (!matched.length) continue;
    await db
      .update(learningTasks)
      .set({ status: 'resolved', resolvedByReviewId: reviewId, resolvedAt: new Date() })
      .where(
        and(
          eq(learningTasks.ownerId, ownerId),
          eq(learningTasks.projectId, archive.interview.projectId),
          eq(learningTasks.origin, 'finding'),
          eq(learningTasks.status, 'pending'),
          inArray(learningTasks.originFindingId, matched),
        ),
      );
  }
}

function extractRubricScore(calls: readonly unknown[]): RubricScore | null {
  for (const call of calls) {
    if (!call || typeof call !== 'object' || !('coachInsight' in call)) continue;
    const parsed = questionCoachInsightSchema.safeParse(call.coachInsight);
    if (parsed.success && parsed.data.rubricScore) return parsed.data.rubricScore;
  }
  return null;
}

/**
 * Loads the most relevant prior scored attempt for a v2 product review item
 * (exact original question for retakes, or latest scored attempt on the same skill in this project).
 * Strictly isolated by `ctx.ownerId`.
 */
async function loadPriorReviewAttempt(
  { db, ownerId }: ServiceContext,
  projectId: string,
  currentReviewId: string,
  item: Item,
): Promise<ProductReviewPriorAttempt | undefined> {
  let target: {
    reviewId: string;
    qaItemId: string;
    revisionId: string;
    answerUtteranceIds: string[];
    score: RubricScore;
  } | null = null;

  if (item.retakeOfReviewId && item.retakeOfQaItemId) {
    const [orig] = await db
      .select({
        reviewId: reviewItems.reviewId,
        qaItemId: reviewItems.qaItemId,
        revisionId: reviewItems.revisionId,
        calls: reviewItems.calls,
        answerUtteranceIds: qaItems.answerUtteranceIds,
      })
      .from(reviewItems)
      .innerJoin(
        qaItems,
        and(
          eq(qaItems.ownerId, ownerId),
          eq(qaItems.revisionId, reviewItems.revisionId),
          eq(qaItems.id, reviewItems.qaItemId),
        ),
      )
      .where(
        and(
          eq(reviewItems.ownerId, ownerId),
          eq(reviewItems.reviewId, item.retakeOfReviewId),
          eq(reviewItems.qaItemId, item.retakeOfQaItemId),
        ),
      )
      .limit(1);
    const score = orig ? extractRubricScore(orig.calls) : null;
    if (orig && score) {
      target = {
        reviewId: orig.reviewId,
        qaItemId: orig.qaItemId,
        revisionId: orig.revisionId,
        answerUtteranceIds: orig.answerUtteranceIds,
        score,
      };
    }
  } else if (item.skillIds.length > 0) {
    const primarySkill = item.skillIds[0]!;
    const candidates = await db
      .select({
        reviewId: reviewItems.reviewId,
        qaItemId: reviewItems.qaItemId,
        revisionId: reviewItems.revisionId,
        calls: reviewItems.calls,
        skillIds: qaItems.skillIds,
        answerUtteranceIds: qaItems.answerUtteranceIds,
      })
      .from(reviews)
      .innerJoin(
        reviewItems,
        and(eq(reviewItems.ownerId, ownerId), eq(reviewItems.reviewId, reviews.id)),
      )
      .innerJoin(
        qaItems,
        and(
          eq(qaItems.ownerId, ownerId),
          eq(qaItems.revisionId, reviewItems.revisionId),
          eq(qaItems.id, reviewItems.qaItemId),
        ),
      )
      .where(
        and(
          eq(reviews.ownerId, ownerId),
          eq(reviews.projectId, projectId),
          eq(reviews.status, 'completed'),
          ne(reviews.id, currentReviewId),
        ),
      )
      .orderBy(desc(reviews.completedAt))
      .limit(20);
    for (const row of candidates) {
      if (!row.skillIds.includes(primarySkill)) continue;
      const score = extractRubricScore(row.calls);
      if (score) {
        target = {
          reviewId: row.reviewId,
          qaItemId: row.qaItemId,
          revisionId: row.revisionId,
          answerUtteranceIds: row.answerUtteranceIds,
          score,
        };
        break;
      }
    }
  }

  if (!target) return undefined;

  const [priorFindings, priorSpeech] = await Promise.all([
    db
      .select({ finding: findings.finding, verdict: findings.verdict })
      .from(findings)
      .where(
        and(
          eq(findings.ownerId, ownerId),
          eq(findings.reviewId, target.reviewId),
          eq(findings.qaItemId, target.qaItemId),
          eq(findings.stage, 'verified'),
          inArray(findings.verdict, ['keep', 'revise']),
        ),
      ),
    target.answerUtteranceIds.length
      ? db
          .select({ text: utterances.text })
          .from(utterances)
          .where(
            and(
              eq(utterances.ownerId, ownerId),
              eq(utterances.revisionId, target.revisionId),
              inArray(utterances.id, target.answerUtteranceIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const priorGaps = priorFindings
    .flatMap((row) =>
      row.finding && row.finding.issueType !== null ? [row.finding.claim.slice(0, 180)] : [],
    )
    .slice(0, 4);
  const priorAnswerExcerpt = priorSpeech
    .map((u) => u.text.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 500);

  return {
    score: target.score,
    gapCount: priorGaps.length,
    priorGaps,
    priorAnswerExcerpt,
  };
}

export function createReviewHandler(
  generate?: typeof generateStructured,
  dispatch: ReviewDispatch & { discovery?: boolean; pipeline?: 'v1' | 'v2' } = {
    schedule: 'length',
  },
): JobHandler {
  const useV2 = dispatch.pipeline === 'v2';
  return async ({ ctx, job, signal, checkpoint, queueMs }) => {
    const started = nowMs();
    const obsolete = async (
      code: 'review_invalid_input' | 'review_source_missing' | 'review_version_changed',
    ): Promise<never> => {
      if (job.state.reviewProgress) {
        const state = { ...job.state };
        delete state.reviewProgress;
        await checkpoint({ step: 'obsolete', state });
      }
      throw new JobFailure(code, false);
    };
    const parsed = reviewPayload.safeParse(job.payload);
    if (!parsed.success) return obsolete('review_invalid_input');
    const { projectId, interviewId, revisionId, basis } = parsed.data;
    const archive = await readReviewArchive(ctx, parsed.data);
    if (!archive) return obsolete('review_source_missing');
    const {
      roleId,
      roleVersion: roleConfigVersion,
      rubricVersion,
      questionsVersion,
    } = archive.interview.state;
    const current = reviewKey(revisionId, rubricVersion, archive.interview.state);
    const key = basis ?? job.state.basis ?? current;
    const outcome = (reviewId: string) => ({
      status: 'succeeded' as const,
      step: 'saved',
      state: { reviewId, basis: String(key) },
    });
    const [completed] = await ctx.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(
        and(
          eq(reviews.ownerId, ctx.ownerId),
          eq(reviews.projectId, projectId),
          eq(reviews.revisionId, revisionId),
          eq(reviews.idempotencyKey, String(key)),
          eq(reviews.status, 'completed'),
        ),
      );
    if (completed) return outcome(completed.id);
    if (key !== current) return obsolete('review_version_changed');
    const { resumeId, jdId } = archive.interview;
    const [role, resume, jd] = await Promise.all([
      readProjectRole(
        ctx,
        projectId,
        roleConfigVersion,
        !!archive.interview.state.materialInterview,
      ),
      resumeId ? readDocument(ctx, projectId, 'resume', resumeId) : null,
      jdId ? readDocument(ctx, projectId, 'job_description', jdId) : null,
    ]);
    if ((resumeId && !resume) || (jdId && !jd)) return obsolete('review_source_missing');
    if (
      role.roleId !== roleId ||
      role.version !== roleConfigVersion ||
      role.rubricVersion !== rubricVersion
    )
      return obsolete('review_version_changed');
    let stages = z.record(z.uuid(), z.json()).catch({}).parse(job.state.reviewProgress);
    const report = await ctx.db.transaction(async (db) => {
      const row = await reserveReview(
        { ...ctx, db },
        {
          projectId,
          interviewId,
          revisionId,
          roleId,
          roleConfigVersion,
          rubricVersion,
          questionsVersion,
          resumeId,
          jdId,
          promptRefs: useV2
            ? { generate: v2ProductReviewPromptRef, verify: v2ProductReviewPromptRef }
            : {
                ...productReviewPromptRefs,
                ...matchingPromptRefs(archive.interview.state),
              },
          idempotencyKey: current,
        },
      );
      if (job.state.reviewId !== row.id || job.state.basis !== current) stages = {};
      await checkpoint(
        { step: 'reviewing', state: { reviewId: row.id, basis: current, reviewProgress: stages } },
        db,
      );
      return row;
    });
    const done = outcome(report.id);
    if (report.status === 'completed') return done;
    const [saved, cards, personalKey] = await Promise.all([
      savedReviewItems(ctx, report.id),
      loadKnowledgeCards(role),
      readDeepSeekKeySuffix(ctx),
    ]);
    const reviewed = new Set(saved.map((q) => q.qaItemId));
    const lengths = new Map(archive.speech.map(({ id, text }) => [id, text.trim().length]));
    const env = getEnv();
    const mode = {
      model: env.DEEPSEEK_MODEL,
      provider: personalKey ? 'deepseek' : env.AI_PROVIDER,
    };
    const useAdvance =
      !useV2 &&
      archive.kind === 'mock' &&
      archive.revisionNo === 1 &&
      !!archive.interview.state.session &&
      (await reviewAdvanceActive(ctx, projectId, interviewId));
    const remaining = archive.items.filter((item) => !reviewed.has(item.id));
    const size = (item: Item) =>
      item.answerUtteranceIds.reduce((sum, id) => sum + (lengths.get(id) ?? 0), 0);
    const hasMaterial = (item: Item) =>
      (archive.kind === 'mock' || archive.kind === 'retake') &&
      !!materialForTurn(
        archive.interview.state,
        archive.interview.state.turns.find((turn) => turn.seq === item.seq),
      );
    const policy = await reviewDispatch(ctx, dispatch, mode, remaining.length);
    const { items: pending, concurrency } = scheduleReview(remaining, job.attempts, size, {
      ...policy,
      hasMaterial,
    });
    const queueStart = nowMs();
    // Timing is per lease. Persist only counts and durations, separate from private drafts.
    const timing = {
      ...mode,
      attempt: job.attempts,
      queueMs: queueMs ?? null,
      setupMs: queueStart - started,
      schedule: policy.schedule,
      concurrency,
      historySamples: policy.history?.length ?? 0,
      items: [] as ReviewItemTime[],
      publishMs: 0,
      elapsedMs: 0,
    };
    // Multiple questions run in parallel. Serialize only their short lease-checked writes:
    // replacing job.state with an older snapshot would silently lose another question's draft.
    let writes = Promise.resolve();
    const persist = (
      id: string,
      update: { stage: JobData[string] } | { result: ReviewResult | ProductReviewResult },
    ) => {
      const write = writes.then(async () => {
        signal.throwIfAborted();
        const next = { ...stages };
        if ('result' in update) delete next[id];
        else next[id] = update.stage;
        const state = { ...done.state, reviewProgress: next, reviewTiming: timing };
        if ('result' in update) {
          await ctx.db.transaction(async (db) => {
            await checkpoint({ step: 'reviewing', state: { ...state, lastQaItemId: id } }, db);
            await saveReviewItem({ ...ctx, db }, report.id, update.result);
          });
        } else await checkpoint({ step: 'reviewing', state });
        stages = next;
      });
      writes = write.catch(() => {});
      return write;
    };
    const reviewItem = async (item: Item, timer: ReturnType<typeof trackItem>) => {
      signal.throwIfAborted();
      const prepared = prepareReviewItem(archive, item, revisionId, role, cards, resume, jd);
      const { input, responseRole, references, contextual, reviewScopeMode, pinnedCard } = prepared;
      let previous: unknown = stages[item.id];
      if (!previous && useAdvance) {
        const checking = nowMs();
        const early = await takeReviewAdvance(
          ctx,
          archive.interview,
          item.seq,
          prepared,
          report.id,
          mode,
          signal,
          dispatch.discovery,
        );
        previous = early;
        timer.item.advanced = !!early?.verification;
        timer.item.advancePartial = !!early && !early.verification;
        timer.item.advanceMs = nowMs() - checking;
      }
      const priorAttempt = useV2
        ? await loadPriorReviewAttempt(ctx, projectId, report.id, item)
        : undefined;
      const reviewPromise: Promise<ReviewResult | ProductReviewResult> = useV2
        ? runProductReview(
            input,
            responseRole,
            references,
            { ...ctx, related: { type: 'review', id: report.id } },
            signal,
            generate,
            { reviewScopeMode, pinnedCard, priorAttempt },
          )
        : runReview(
            input,
            responseRole,
            references,
            { ...ctx, related: { type: 'review', id: report.id } },
            signal,
            generate,
            {
              checkMaterialEvidence: true,
              discovery: dispatch.discovery,
              reviewScopeMode,
              pinnedCard,
              progress: {
                ownerId: ctx.ownerId,
                reviewId: report.id,
                ...mode,
                previous,
                stage: timer.stage,
                save: (value) =>
                  timer.write(() => persist(item.id, { stage: z.json().parse(value) })),
              },
            },
          );
      return reviewPromise
        .then((result): ReviewResult | ProductReviewResult => {
          if (!contextual || result.status !== 'reviewed') return result;
          return {
            ...result,
            verified: result.verified.map((f) => ({ ...f, nextAction: null })),
          } as ReviewResult | ProductReviewResult;
        })
        .catch((error: unknown) => {
          if (error instanceof ModelCallError) {
            const retryable =
              error.code !== 'provider_error' ||
              error.httpStatus === null ||
              error.httpStatus === 429 ||
              error.httpStatus >= 500;
            throw new JobFailure('review_' + error.code, retryable);
          }
          throw error;
        });
    };
    let nextItem = 0;
    let failed = false;
    const processItems = async () => {
      try {
        while (!failed && nextItem < pending.length) {
          const item = pending[nextItem++]!;
          const timer = trackItem(item.seq, size(item), hasMaterial(item), queueStart);
          timing.items.push(timer.item);
          const result = await reviewItem(item, timer);
          await timer.write(() => persist(item.id, { result }));
          timer.end();
        }
      } catch (error) {
        failed = true;
        throw error;
      }
    };
    // Drain in-flight work before releasing the lease. Each verified item can be read independently.
    const results = await Promise.allSettled(Array.from({ length: concurrency }, processItems));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const publishing = nowMs();
    await ctx.db.transaction(async (db) => {
      await checkpoint({ step: done.step, state: { ...done.state, reviewTiming: timing } }, db);
      await publishReview({ ...ctx, db }, report.id, archive);
      if (useAdvance) await cancelReviewAdvance({ ...ctx, db }, projectId, interviewId, 'consumed');
    });
    timing.publishMs = nowMs() - publishing;
    timing.elapsedMs = nowMs() - started;
    return { ...done, state: { ...done.state, reviewTiming: timing } };
  };
}

/**
 * PrepLoop v2.0 unified product review handler: runs `runProductReview` (single uncapped
 * thinking pass producing coherent findings + hiring coach insights, isolated from `eval/`).
 */
export function createV2ReviewHandler(
  generate?: typeof generateStructured,
  dispatch: ReviewDispatch = { schedule: 'length' },
): JobHandler {
  return createReviewHandler(generate, { ...dispatch, pipeline: 'v2' });
}
