import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import { mainQuestionDraft } from '../agents/interviewer/schema';
import { ModelCallError } from '../ai/types';
import type { generateStructured } from '../ai';
import { readInterview, type SavedInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { jobs } from '../db/schema';
import { advanceInterview, type InterviewState } from '../domain/interview-state';
import { fitsExchange, nextIndependentTopic } from '../domain/prepared-question';
import { materialOpportunity } from '../domain/interview-material';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { interviewMainCriteria, runInterviewStep } from '../pipelines/interview-step';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { materialCandidates } from './personal-materials';
import { readProjectRole } from './project-role';
import type { RoleConfig } from '../content/role-config';

export const previewJobType = 'interview.preview';
const payload = interviewIds.extend({ seq: z.int().positive(), publishedAt: z.iso.datetime() });
const preview = z.strictObject({
  anchor: payload,
  roleVersion: z.string(),
  resumeId: z.uuid().nullable(),
  jdId: z.uuid().nullable(),
  mainIndex: z.int().positive(),
  draft: mainQuestionDraft,
  call: z.strictObject({
    invocationId: z.uuid(),
    attempt: z.int().positive(),
    promptRef: z.string(),
  }),
});
const previewKey = (id: string, seq: number) => id + '/' + seq;

export async function queuePreview(ctx: ServiceContext, row: SavedInterview) {
  const last = row.state.turns.at(-1);
  if (!last?.publishedAt || !nextIndependentTopic(row.state)) return;
  await enqueueJob(ctx, {
    type: previewJobType,
    idempotencyKey: previewKey(row.id, last.seq),
    payload: {
      projectId: row.projectId,
      interviewId: row.id,
      seq: last.seq,
      publishedAt: last.publishedAt,
    },
    maxAttempts: 1,
  });
}

/** Background lane only. The job cannot change the interview or make a draft visible. */
export function createPreviewHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint, queueMs }) => {
    const parsed = payload.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('interview_invalid_input', false);
    const anchor = parsed.data;
    const { projectId, interviewId, seq, publishedAt } = anchor;
    const unused = { status: 'succeeded', step: 'unused', state: {} } as const;
    const row = await readInterview(ctx, projectId, interviewId);
    const current = row?.state.turns.at(-1);
    if (!row || row.endedAt || current?.seq !== seq || current.publishedAt !== publishedAt)
      return unused;
    const state = nextIndependentTopic(row.state);
    if (!state) return unused;
    const { roleVersion, mainIndex } = state;
    const { resumeId, jdId } = row;
    const role = await readProjectRole(ctx, projectId, roleVersion);
    const topic = state.plan[mainIndex]!;
    const target = [
      topic.focus,
      topic.practice?.routeExercise,
      ...interviewMainCriteria(role, state).map((c) => c.description),
    ]
      .filter(Boolean)
      .join(' ');
    // A fresh private reference needs the normal foreground selection and checkpoint.
    if ((await materialCandidates(ctx, projectId, target)).length) return unused;
    const [resume, jd] = await Promise.all([
      resumeId ? readDocument(ctx, projectId, 'resume', resumeId) : null,
      jdId ? readDocument(ctx, projectId, 'job_description', jdId) : null,
    ]);
    const issues = new Set<string>();
    const diagnostic = () => ({
      ...(queueMs !== undefined && { queueMs }),
      ...(issues.size && { issues: [...issues] }),
    });
    let next;
    try {
      next = await runInterviewStep(
        state,
        role,
        { resume: resume?.text ?? '', job_description: jd?.text ?? '' },
        {
          ...ctx,
          onInterviewIssue: (kind) => {
            issues.add(kind);
          },
          related: { type: 'interview', id: interviewId },
        },
        AbortSignal.any([signal, AbortSignal.timeout(18_000)]),
        generate,
        undefined,
        'preview',
      );
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ModelCallError)) throw error;
      await checkpoint({ step: 'discarded', state: diagnostic() });
      throw new JobFailure('interview_' + error.code, false);
    }
    const { call, question, material, basis, questionTemplateId, targetCriterionIds } =
      next.turns.at(-1)!;
    if (basis) return unused;
    const latest = await readInterview(ctx, projectId, interviewId);
    if (
      !latest ||
      latest.endedAt ||
      latest.state.mainIndex !== row.state.mainIndex ||
      latest.state.turns[seq - 1]?.publishedAt !== publishedAt ||
      latest.state.turns[seq - 1]?.skipped
    )
      return unused;
    const saved = preview.parse({
      anchor,
      roleVersion,
      resumeId,
      jdId,
      mainIndex,
      call,
      draft: {
        question,
        ...(material && { material }),
        basis,
        questionTemplateId,
        targetCriterionIds,
      },
    });
    return { status: 'succeeded', step: 'ready', state: saved };
  };
}

export async function tryPreparedQuestion(
  ctx: ServiceContext,
  row: SavedInterview,
  state: InterviewState,
  role: RoleConfig,
  observe?: (reason: string) => void,
) {
  if (
    state.status !== 'asking' ||
    state.followUpIndex ||
    !state.session?.minutes ||
    state.session.minutes < 30
  )
    return;
  const last = state.turns.at(-1);
  if (!last?.answer || last.decision?.applied !== 'next_question') return;
  const first = state.turns[(last.parentSeq ?? last.seq) - 1];
  if (!first?.publishedAt) return;
  const [job] = await ctx.db
    .select({ state: jobs.state, status: jobs.status })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, previewJobType),
        eq(jobs.idempotencyKey, ctx.ownerId + '/' + previewKey(row.id, first.seq)),
      ),
    );
  if (!job) {
    observe?.('not_scheduled');
    return;
  }
  if (job.status !== 'succeeded') {
    observe?.(job.status);
    return;
  }
  const parsed = preview.safeParse(job.state);
  if (!parsed.success) {
    observe?.('unused');
    return;
  }
  const { anchor, roleVersion, resumeId, jdId, mainIndex, draft, call } = parsed.data;
  if (
    anchor.projectId !== row.projectId ||
    anchor.interviewId !== row.id ||
    anchor.seq !== first.seq ||
    anchor.publishedAt !== first.publishedAt ||
    roleVersion !== state.roleVersion ||
    resumeId !== row.resumeId ||
    jdId !== row.jdId ||
    mainIndex !== state.mainIndex
  ) {
    observe?.('stale');
    return;
  }
  if (draft.material && !materialOpportunity(state)) {
    observe?.('material');
    return;
  }
  if (!fitsExchange(state, draft)) {
    observe?.(
      last.decision.proposal?.decision === 'next_question' &&
        last.decision.proposal.continuationQuote
        ? 'continuation'
        : 'exchange_changed',
    );
    return;
  }
  const criteria = interviewMainCriteria(role, state);
  if (draft.targetCriterionIds.some((id) => !criteria.some((c) => c.criterionId === id))) {
    observe?.('criterion');
    return;
  }
  const next = advanceInterview(state, { type: 'present_main', draft, call });
  observe?.('adopted');
  next.turns.at(-1)!.prepared = true;
  return next;
}
