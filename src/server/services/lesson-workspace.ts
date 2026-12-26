import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { lessonResponse, type LessonStepTarget } from '../../lib/lesson';
import { typicalDuration, type LessonGenerationSnapshot } from '../../lib/lesson-generation';
import { criteriaCovered } from '../domain/lesson-review';
import { openingReady } from '../agents/tutor/opening';
import {
  hasCurrentLessonAudits,
  lessonProgressSchema,
  planCheckpointSchema,
} from '../pipelines/lesson';
import { readProject } from '../db/repositories/projects';
import { jobs, lessonStepAnswers } from '../db/schema';
import { AppError } from '../errors';
import { personalSkillUnavailable } from './project-role';
import { classroomRecords, saveCourseAttempt } from './classroom';
import type { ServiceContext } from './context';
import {
  lessonBriefSchema,
  lessonJobPayload,
  lessonJobType,
  lessonPrepJobType,
  readLesson,
} from './lessons';

export async function lessonWorkspace(ctx: ServiceContext, projectId: string, lessonId: string) {
  const course = await readLesson(ctx, projectId, lessonId);
  if (course) {
    const [records, rows, unavailable] = await Promise.all([
      classroomRecords(ctx, course),
      ctx.db
        .select({ stepId: lessonStepAnswers.stepId, response: lessonStepAnswers.response })
        .from(lessonStepAnswers)
        .where(
          and(eq(lessonStepAnswers.ownerId, ctx.ownerId), eq(lessonStepAnswers.lessonId, lessonId)),
        ),
      personalSkillUnavailable(ctx, projectId, course.skillId),
    ]);
    return {
      ...records,
      ...(unavailable && { practiceUnavailable: true }),
      kind: 'ready' as const,
      course,
      answers: Object.fromEntries(rows.map((row) => [row.stepId, row.response])),
    };
  }
  if (!(await readProject(ctx, projectId))) return null;
  const [job] = await ctx.db
    .select({
      status: jobs.status,
      step: jobs.step,
      state: jobs.state,
      payload: jobs.payload,
      error: jobs.lastError,
      runAfter: jobs.runAfter,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.id, lessonId),
        inArray(jobs.type, [lessonJobType, lessonPrepJobType]),
      ),
    );
  const input = lessonJobPayload.safeParse(job?.payload);
  if (!job || !input.success || input.data.projectId !== projectId) return null;
  const state = job.state;
  const active = job.status === 'running' || job.status === 'queued';
  const introductory =
    active && 'staged' in input.data && input.data.staged
      ? job.step === 'generating'
        ? planCheckpointSchema.safeParse(state)
        : job.step === 'auditing' && !state.audit
          ? lessonProgressSchema.safeParse(state)
          : undefined
      : undefined;
  const early = introductory?.success ? introductory.data : undefined;
  const earlyAudit = early?.openingAudit?.output;
  const verifiedOpening =
    earlyAudit && openingReady(earlyAudit) ? early?.opening?.output.steps[0] : undefined;
  // The existing full-draft gate remains as a fallback and for jobs queued before staged writing.
  const checked =
    active && (job.step === 'checking_practice' || job.step === 'publishing')
      ? lessonProgressSchema.safeParse(state)
      : undefined;
  const latest =
    checked?.success && hasCurrentLessonAudits(checked.data) && !checked.data.revised
      ? (checked.data.revisions?.at(-1) ?? {
          draft: checked.data.initial,
          audit: checked.data.audit,
        })
      : undefined;
  const first =
    latest?.audit &&
    !latest.audit.output.moreIssues &&
    criteriaCovered(latest.audit.output) &&
    latest.audit.output.edits.length === 0
      ? latest.draft.output.steps[0]
      : verifiedOpening;
  const publicHits = input.data.version === 5 ? input.data.publicCandidates.hits : [];
  const selected = (checked?.success ? checked.data : early)?.sourceSelection?.passages;
  // A source choice is only an index into the immutable public snapshot, never model-authored text.
  let brief = 'brief' in input.data ? input.data.brief : undefined;
  if (!brief && active && input.data.version === 5) {
    const selection = planCheckpointSchema.shape.sourceSelection.safeParse(state.sourceSelection);
    const choice = selection.success ? selection.data : undefined;
    if (choice?.call && choice.passages.every((n) => n <= publicHits.length)) {
      for (const n of choice.passages) {
        const hit = publicHits[n - 1]!;
        const excerpt = lessonBriefSchema.safeParse({
          title: hit.title,
          text: hit.text,
          reference: {
            title: hit.sourceTitle,
            url: hit.sourceUrl,
            sourceVersion: hit.sourceVersion,
          },
        });
        if (excerpt.success) {
          brief = excerpt.data;
          break;
        }
      }
    }
  }
  const references = new Map<string, { title: string; url: string; sourceVersion: string }>();
  for (const n of first?.sourceNumbers ?? []) {
    const hitIndex = selected?.[n - 1];
    const hit = hitIndex && publicHits[hitIndex - 1];
    if (hit)
      references.set(hit.sourceUrl + ':' + hit.sourceVersion, {
        title: hit.sourceTitle,
        url: hit.sourceUrl,
        sourceVersion: hit.sourceVersion,
      });
  }
  const generation: LessonGenerationSnapshot = {
    status: job.status,
    step: job.step,
    hasPlan: Boolean(state.plan) || job.step !== 'generating',
    usesPublicSources: input.data.version === 5,
    hasSourceSelection: Boolean(state.sourceSelection),
    revisions: Array.isArray(state.revisions) ? state.revisions.length : 0,
    checkedPractice: Boolean(state.transfer || state.solution),
  };
  return {
    kind: 'job' as const,
    status: job.status,
    error: job.error,
    source: input.data.source,
    ...(brief && { brief }),
    ...('warmup' in input.data && input.data.warmup && { warmup: input.data.warmup }),
    ...(first && {
      preview: {
        title: first.title,
        text: first.body,
        ...(first.diagram && { diagram: first.diagram }),
        references: [...references.values()],
      },
    }),
    generation,
    // The current attempt starts when the job became due; a retry moves this forward.
    attemptStartedAt: job.runAfter.toISOString(),
    attemptElapsedMs: Date.now() - job.runAfter.getTime(),
    typical: await typicalLessonDuration(ctx),
  };
}

async function typicalLessonDuration(ctx: ServiceContext) {
  const rows = await ctx.db
    .select({ runAfter: jobs.runAfter, updatedAt: jobs.updatedAt })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, lessonJobType),
        eq(jobs.status, 'succeeded'),
        sql`${jobs.state}->>'publicEdition' is null`,
      ),
    )
    .orderBy(desc(jobs.updatedAt))
    .limit(9);
  return typicalDuration(rows.map((row) => row.updatedAt.getTime() - row.runAfter.getTime()));
}

export async function saveStepAnswer(
  ctx: ServiceContext,
  target: LessonStepTarget,
  response: string,
  attemptId: string = randomUUID(),
  previousAttemptId?: string,
) {
  const { projectId, lessonId, stepId } = target;
  const row = await readLesson(ctx, projectId, lessonId);
  const itemIndex = row?.content.steps.findIndex((step) => step.id === stepId && step.check);
  if (!row || itemIndex === undefined || itemIndex < 0) throw new AppError('not_found');
  const answer = lessonResponse.safeParse(response);
  if (
    !answer.success ||
    !z.uuid().safeParse(attemptId).success ||
    (previousAttemptId !== undefined && !z.uuid().safeParse(previousAttemptId).success)
  )
    throw new AppError('validation');
  const result = await saveCourseAttempt(
    ctx,
    row,
    { itemIndex, attemptId, previousAttemptId, response: answer.data },
    stepId,
  );
  return result.response;
}
