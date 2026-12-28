import { setTimeout as delay } from 'node:timers/promises';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import {
  mainQuestionDraft,
  materialAssessment,
  validSpokenTargets,
} from '../agents/interviewer/schema';
import { ModelCallError } from '../ai/types';
import type { generateStructured } from '../ai';
import { readInterview, type SavedInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import { jobs } from '../db/schema';
import { advanceInterview, type InterviewState } from '../domain/interview-state';
import {
  canUseIndependentDraft,
  fitsExchange,
  nextIndependentTopic,
} from '../domain/prepared-question';
import { materialOpportunity } from '../domain/interview-material';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import {
  alternateQuestionCriteria,
  interviewMainCriteria,
  runInterviewStep,
} from '../pipelines/interview-step';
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
  materialCheck: materialAssessment.optional(),
  call: z.strictObject({
    invocationId: z.uuid(),
    attempt: z.int().positive(),
    promptRef: z.string(),
  }),
});
const previewKey = (id: string, seq: number) => id + '/' + seq;

export async function queuePreview(ctx: ServiceContext, row: SavedInterview) {
  if (row.state.session?.round === 'project_deep_dive') return;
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
    if (
      !row ||
      row.endedAt ||
      row.state.session?.round === 'project_deep_dive' ||
      current?.seq !== seq ||
      current.publishedAt !== publishedAt
    )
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
          beforeCall: async (purpose) => {
            if (purpose === 'interview.check_material')
              await checkpoint({ step: 'checking', state: diagnostic() });
          },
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
    const {
      call,
      question,
      material,
      basis,
      questionTemplateId,
      targetCriterionIds,
      spokenTargets,
      openQuestion,
      materialCheck,
    } = next.turns.at(-1)!;
    if (basis || (material && !materialCheck?.usable)) return unused;
    const latest = await readInterview(ctx, projectId, interviewId);
    if (
      !latest ||
      latest.endedAt ||
      (latest.state.mainIndex !== row.state.mainIndex &&
        !(
          latest.state.status === 'asking' &&
          latest.state.mainIndex === mainIndex &&
          !latest.state.followUpIndex
        )) ||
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
      ...(materialCheck && { materialCheck }),
      draft: {
        question,
        ...(material && { material }),
        basis,
        questionTemplateId,
        targetCriterionIds,
        ...(openQuestion && { openQuestion }),
        ...(spokenTargets && { spokenTargets }),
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
  waitForRunning?: AbortSignal,
) {
  if (
    state.status !== 'asking' ||
    state.followUpIndex ||
    !state.session?.minutes ||
    state.session.minutes < 15 ||
    state.session.round === 'project_deep_dive'
  )
    return;
  const last = state.turns.at(-1);
  if (!last?.answer || last.decision?.applied !== 'next_question') return;
  if (
    last.decision.proposal?.decision === 'next_question' &&
    last.decision.proposal.continuationQuote
  ) {
    observe?.('continuation');
    return;
  }
  const first = state.turns[(last.parentSeq ?? last.seq) - 1];
  if (!first?.publishedAt) return;
  if (!canUseIndependentDraft(state)) {
    observe?.('exchange_changed');
    return;
  }
  const readPreview = async () => {
    const [job] = await ctx.db
      .select({ state: jobs.state, status: jobs.status, step: jobs.step })
      .from(jobs)
      .where(
        and(
          eq(jobs.ownerId, ctx.ownerId),
          eq(jobs.type, previewJobType),
          eq(jobs.idempotencyKey, ctx.ownerId + '/' + previewKey(row.id, first.seq)),
        ),
      );
    return job;
  };
  let job = await readPreview();
  let waited = false;
  if (job?.status === 'running' && waitForRunning) {
    // Queued work may need this very worker. Only wait on a running job.
    // An active audit already has a complete draft. Reuse it within the shared turn budget.
    const start = Date.now();
    const generationWindow = materialOpportunity(state) ? 4000 : 1600;
    while (job?.status === 'running') {
      const remaining = (job.step === 'checking' ? 7000 : generationWindow) - (Date.now() - start);
      if (remaining <= 0) break;
      await delay(Math.min(remaining, waited ? 200 : 100), undefined, { signal: waitForRunning });
      waited = true;
      job = await readPreview();
    }
  }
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
  const { anchor, roleVersion, resumeId, jdId, mainIndex, draft, call, materialCheck } =
    parsed.data;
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
  // Older saved previews may predate the persisted evidence check.
  if (draft.material && (!materialOpportunity(state) || !materialCheck?.usable)) {
    observe?.('material');
    return;
  }
  if (!fitsExchange(state, draft)) {
    observe?.('exchange_changed');
    return;
  }
  const criteria = [
    ...interviewMainCriteria(role, state),
    ...alternateQuestionCriteria(role, state),
  ];
  if (
    (draft.openQuestion && draft.targetCriterionIds.length) ||
    !validSpokenTargets(
      draft,
      criteria.map((c) => c.criterionId),
    ) ||
    (criteria.length && !draft.openQuestion && draft.targetCriterionIds.length !== 1) ||
    draft.targetCriterionIds.some((id) => !criteria.some((c) => c.criterionId === id))
  ) {
    observe?.('criterion');
    return;
  }
  const next = advanceInterview(state, { type: 'present_main', draft, call, materialCheck });
  observe?.(waited ? 'adopted_after_wait' : 'adopted');
  next.turns.at(-1)!.prepared = true;
  return next;
}
