import { setTimeout as delay } from 'node:timers/promises';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import type { generateStructured } from '../ai';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import { readDeepSeekKeySuffix } from '../db/repositories/deepseek-keys';
import { readInterview, type SavedInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { jobs } from '../db/schema';
import { materialForTurn } from '../domain/interview-material';
import { getEnv } from '../env';
import { leaseDurationMs } from '../jobs/queue';
import { JobFailure, type JobData } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { runReview } from '../pipelines/review';
import { restore, reviewSignature } from '../pipelines/review/checkpoint';
import { prepareReview } from '../pipelines/review/context';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { readProjectRole } from './project-role';
import { prepareReviewItem, textArchive, type PreparedReviewItem } from './review-item';
import { nowMs, trackItem } from './review-timing';

export const reviewAdvanceType = 'review.advance';
const maxItems = 12;
const maxAttempts = 6;
const maxMs = 180_000;
// A delayed cleanup job is also the opt-in ticket. A closed interview cannot renew it.
const envelope = interviewIds.extend({
  seq: z.int().min(0).max(maxItems),
  material: z.boolean().optional(),
});
const key = (interviewId: string, seq: number) => interviewId + '/' + seq;
const scope = (ctx: ServiceContext, projectId: string, interviewId: string) =>
  and(
    eq(jobs.ownerId, ctx.ownerId),
    eq(jobs.type, reviewAdvanceType),
    sql`${jobs.payload}->>'projectId'=${projectId} and ${jobs.payload}->>'interviewId'=${interviewId}`,
  );
const ownedKey = (ctx: ServiceContext, interviewId: string, seq: number) =>
  eq(jobs.idempotencyKey, ctx.ownerId + '/' + key(interviewId, seq));

export async function enableReviewAdvance(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
) {
  if (getEnv().REVIEW_ADVANCE_ENABLED !== 'true') return;
  const row = await readInterview(ctx, projectId, interviewId);
  if (
    !row?.state.session ||
    row.source !== 'mock' ||
    row.endedAt ||
    row.state.guidedPractice ||
    row.state.materialInterview
  )
    return;
  const id = await enqueueJob(ctx, {
    type: reviewAdvanceType,
    idempotencyKey: key(interviewId, 0),
    payload: { projectId, interviewId, seq: 0 },
  });
  await ctx.db
    .update(jobs)
    .set({ runAfter: sql`${jobs.createdAt}+interval '2 hours'` })
    .where(and(scope(ctx, projectId, interviewId), eq(jobs.id, id), eq(jobs.status, 'queued')));
}

export async function reviewAdvanceActive(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
) {
  if (getEnv().REVIEW_ADVANCE_ENABLED !== 'true') return false;
  const [ticket] = await ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        scope(ctx, projectId, interviewId),
        ownedKey(ctx, interviewId, 0),
        eq(jobs.status, 'queued'),
        gt(jobs.runAfter, sql`statement_timestamp()`),
      ),
    );
  return !!ticket;
}

const release = {
  status: 'cancelled' as const,
  claimToken: null,
  lockedBy: null,
  heartbeatAt: null,
};

export async function cancelReviewAdvance(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  reason: 'expired' | 'revoked' | 'consumed' = 'revoked',
) {
  // The expiry worker must retain its own lease until it acknowledges cleanup.
  await ctx.db
    .update(jobs)
    .set({
      ...release,
      // Keep success/failure and the cost ledger for post-run accounting.
      status: sql`case when ${jobs.status} in ('queued','running') then 'cancelled' else ${jobs.status} end`,
      step: reason,
      state: sql`${jobs.state} - 'stages'`,
    })
    .where(
      and(
        scope(ctx, projectId, interviewId),
        reason === 'expired' ? sql`${jobs.payload}->>'seq'<>'0'` : undefined,
      ),
    );
}

export async function closeReviewAdvanceQueue(ctx: ServiceContext, row: SavedInterview) {
  if (getEnv().REVIEW_ADVANCE_ENABLED !== 'true') return;
  await ctx.db
    .update(jobs)
    .set({ ...release, step: 'closed' })
    .where(
      and(
        scope(ctx, row.projectId, row.id),
        eq(jobs.status, 'queued'),
        sql`${jobs.payload}->>'seq'<>'0'`,
      ),
    );
}

export async function queueReviewAdvance(ctx: ServiceContext, row: SavedInterview) {
  const { id: interviewId, projectId, state } = row;
  const turn = state.turns.at(-1);
  if (
    !turn ||
    turn.seq > maxItems ||
    row.ownerId !== ctx.ownerId ||
    row.source !== 'mock' ||
    row.endedAt ||
    !state.session ||
    state.materialInterview ||
    !turn.answer ||
    turn.answerAudioId ||
    turn.hintLevel ||
    !(await reviewAdvanceActive(ctx, projectId, interviewId))
  )
    return;
  await enqueueJob(ctx, {
    type: reviewAdvanceType,
    idempotencyKey: key(interviewId, turn.seq),
    payload: { projectId, interviewId, seq: turn.seq, material: !!materialForTurn(state, turn) },
    maxAttempts: 1,
  });
}

// Scope a private snapshot to the owner, immutable source versions, lineage and submission.
// The pipeline additionally signs every word, ID, retrieval result, rubric, model and prompt.
function advanceId(row: SavedInterview, seq: number) {
  const { state } = row;
  const turn = state.turns.find((t) => t.seq === seq)!;
  return JSON.stringify([
    'advance-v1',
    row.ownerId,
    row.projectId,
    row.id,
    row.resumeId,
    row.jdId,
    state.questionsVersion,
    seq,
    turn.parentSeq,
    turn.mainIndex,
    turn.answeredAt,
    turn.reviewScope,
    turn.targetCriterionIds,
  ]);
}

export function createReviewAdvanceHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal: lease, queueMs, checkpoint }) => {
    const parsed = envelope.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('review_invalid_input', false);
    const { projectId, interviewId, seq } = parsed.data;
    const done = { status: 'succeeded', step: 'unused', state: {} } as const;
    if (!seq) {
      await cancelReviewAdvance(ctx, projectId, interviewId, 'expired');
      return { ...done, step: 'expired' };
    }
    if (!(await reviewAdvanceActive(ctx, projectId, interviewId))) return done;
    const row = await readInterview(ctx, projectId, interviewId);
    if (
      !row?.state.session ||
      row.source !== 'mock' ||
      row.endedAt ||
      row.state.materialInterview ||
      row.state.guidedPractice
    )
      return done;
    const archive = textArchive(row, seq);
    const item = archive?.items.at(-1);
    if (!archive || !item || item.seq !== seq) return done;
    const [role, resume, jd, personal] = await Promise.all([
      readProjectRole(ctx, projectId, row.state.roleVersion),
      row.resumeId ? readDocument(ctx, projectId, 'resume', row.resumeId) : null,
      row.jdId ? readDocument(ctx, projectId, 'job_description', row.jdId) : null,
      readDeepSeekKeySuffix(ctx),
    ]);
    if ((row.resumeId && !resume) || (row.jdId && !jd)) return done;
    const { input, responseRole, references, pinnedCard, reviewScopeMode } = prepareReviewItem(
      archive,
      item,
      'pending',
      role,
      await loadKnowledgeCards(role),
      resume,
      jd,
    );
    const env = getEnv();
    const signal = AbortSignal.any([lease, AbortSignal.timeout(maxMs)]);
    const timer = trackItem(
      seq,
      archive.speech.at(-1)!.text.trim().length,
      !!input.questionMaterial,
      nowMs(),
    );
    let attempts = 0;
    let stages: JobData[string] = null;
    const beforeCall = async () => {
      if (++attempts > maxAttempts || !(await reviewAdvanceActive(ctx, projectId, interviewId)))
        throw new JobFailure('advance_stopped', false);
    };
    await runReview(
      input,
      responseRole,
      references,
      { ...ctx, related: { type: 'review.advance', id: job.id }, beforeCall },
      signal,
      generate,
      {
        checkMaterialEvidence: true,
        pinnedCard,
        reviewScopeMode,
        progress: {
          ownerId: ctx.ownerId,
          reviewId: advanceId(row, seq),
          provider: personal ? 'deepseek' : env.AI_PROVIDER,
          model: env.DEEPSEEK_MODEL,
          previous: null,
          stage: timer.stage,
          save: async (value) => {
            stages = z.json().parse(value);
            // Partial work is private. Even a completed draft must pass the normal
            // independent checks before a finding can reach a formal review.
            await checkpoint({
              step: 'checking',
              state: { stages, attempts, queueMs: queueMs ?? null },
            });
          },
        },
      },
    );
    timer.end();
    signal.throwIfAborted();
    if (!stages || !(await reviewAdvanceActive(ctx, projectId, interviewId))) return done;
    return {
      ...done,
      step: 'checked',
      state: { stages, timing: timer.item, attempts, queueMs: queueMs ?? null },
    };
  };
}

async function waitForAdvance(
  ctx: ServiceContext,
  row: SavedInterview,
  seq: number,
  signal: AbortSignal,
) {
  const deadline = nowMs() + maxMs + 1000;
  while (nowMs() < deadline) {
    signal.throwIfAborted();
    const [result] = await ctx.db
      .select({
        status: jobs.status,
        heartbeatAt: jobs.heartbeatAt,
        stages: sql<unknown>`case when ${jobs.status}<>'running' then ${jobs.state}->'stages' end`,
      })
      .from(jobs)
      .where(
        and(
          scope(ctx, row.projectId, row.id),
          ownedKey(ctx, row.id, seq),
          inArray(jobs.status, ['running', 'succeeded', 'failed']),
        ),
      );
    if (!result || result.status !== 'running') return result?.stages;
    if (!result.heartbeatAt || Date.now() - result.heartbeatAt.getTime() >= leaseDurationMs) return;
    await delay(250, undefined, { signal });
  }
}

// Rebuild the pending IDs from the FINAL transcript, never from a guessed string match.
// Re-run the ordinary review pipeline afterward: validation, attribution, quantities,
// evidence spans, action rules and final writes all use the actual archive and report.
export async function takeReviewAdvance(
  ctx: ServiceContext,
  row: SavedInterview,
  seq: number,
  prepared: PreparedReviewItem,
  reviewId: string,
  mode: { model: string; provider: string },
  signal: AbortSignal,
  discovery = true,
) {
  if (!textArchive(row, seq)) return;
  const previous = await waitForAdvance(ctx, row, seq, signal);
  if (!previous || !(await reviewAdvanceActive(ctx, row.projectId, row.id))) return;
  const { input, responseRole, references, pinnedCard, reviewScopeMode } = prepared;
  const local = new Map(input.utterances.map(({ utteranceId }, i) => [utteranceId, 'u' + i]));
  const real = new Map([...local].map(([id, label]) => [label, id]));
  const pending = prepareReview(
    {
      ...input,
      revisionId: 'pending',
      qaItemId: 'q' + seq,
      utterances: input.utterances.map((u) => ({
        ...u,
        utteranceId: local.get(u.utteranceId)!,
        revisionId: 'pending',
      })),
      questionUtteranceIds: input.questionUtteranceIds.map((id) => local.get(id)!),
      answerUtteranceIds: input.answerUtteranceIds.map((id) => local.get(id)!),
    },
    responseRole,
    references,
    pinnedCard,
    reviewScopeMode,
  );
  const cached = restore(
    pending,
    {
      ownerId: ctx.ownerId,
      reviewId: advanceId(row, seq),
      ...mode,
      previous,
      save: async () => {},
    },
    discovery,
  );
  if (!cached.draft && !cached.discovery && !cached.boundary) return;
  const proposals = [
    ...(cached.draft?.output.findings ?? []),
    ...(cached.discovery?.output.findings ?? []),
    ...(cached.verification?.output.decisions.flatMap((d) =>
      d.verdict === 'revise' ? [d.replacement] : [],
    ) ?? []),
  ];
  for (const proposal of proposals)
    for (const span of proposal.evidence) {
      const id = real.get(span.utteranceId);
      if (!id) return;
      span.utteranceId = id;
    }
  const final = prepareReview(input, responseRole, references, pinnedCard, reviewScopeMode);
  return {
    ...cached,
    signature: reviewSignature(final, { ownerId: ctx.ownerId, reviewId, ...mode }, discovery),
  };
}
