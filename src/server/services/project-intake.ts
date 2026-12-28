import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { projectPlanVersion } from '../../lib/config-version';
import {
  documentTextSchema,
  projectIdSchema,
  documentInputSchema,
  type DocumentKind,
  maxDocumentBytes,
} from '../../lib/project-documents';
import { trimProjectTitle } from '../../lib/project-heading';
import { confirmInternetTarget } from '../agents/planner/internet-role';
import { internetRole, targetSignal } from '../domain/internet-role';
import { draftIntake, intakeDraftSchema } from '../agents/planner/intake';
import { matchIntake } from '../agents/planner/intake-match';
import type { generateStructured } from '../ai';
import { listRoleIds, loadRoleConfig } from '../content/load-role-config';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import {
  archiveProjectRoute,
  readProject,
  insertProject,
  projectScope,
} from '../db/repositories/projects';
import { appendDocument, readDocument } from '../db/repositories/project-documents';
import { and, eq, sql } from 'drizzle-orm';
import type { FileStorage } from '../storage/file-storage';
import { projects, jobs } from '../db/schema';
import { AppError } from '../errors';
import type { JobHandler } from '../jobs/worker';
import { JobFailure } from '../jobs/types';
import {
  encodeSnapshot,
  projectCurriculum,
  reviseIntakePlan,
  snapshotSchema,
} from './project-role';
import { planSections, queueSection, type Snapshot } from './section-outline';
import { requestPreparation } from './prep-checklists';
import { enqueueJob } from './jobs';
import { requireAccountModelAccess } from './deepseek-keys';
import { stageDocumentFile } from './project-documents';
import { findMediaAsset } from '../db/repositories/media-assets';
import { getEnv } from '../env';
import { LocalFileStorage } from '../storage/local-file-storage';
import type { ServiceContext } from './context';
import { goalRemainder, intakeDocumentStatus } from '../domain/intake-documents';
import { warmupCard } from '../domain/preparation-warmup';

import { intakeJobType, routeRefreshStatus } from './project-refresh';
export { intakeJobType };
const attachment = documentInputSchema.options[1].shape.file;
export const intakeInputSchema = z
  .strictObject({
    goal: documentTextSchema.optional(),
    resume: attachment.optional(),
    jd: attachment.optional(),
  })
  .refine((v) => !!(v.goal || v.resume || v.jd), '请写下目标或添加一份资料。')
  .refine(
    (v) => (v.resume?.size ?? 0) + (v.jd?.size ?? 0) <= maxDocumentBytes,
    '附件合计最多 5 MiB。',
  );
const payloadSchema = z.strictObject({
  requestHash: z.string().optional(),
  refresh: z.literal(true).optional(),
  projectId: projectIdSchema,
  resumeId: z.uuid().nullable(),
  jdId: z.uuid().nullable(),
});
export async function beginIntake(
  ctx: ServiceContext,
  id: string,
  data: z.input<typeof intakeInputSchema>,
  storage: FileStorage = new LocalFileStorage(getEnv().STORAGE_DIR),
) {
  projectIdSchema.parse(id);
  const { goal = '', resume, jd } = intakeInputSchema.parse(data);
  const hashes = await Promise.all(
    [resume, jd].map(async (file) =>
      file
        ? [
            file.name,
            createHash('sha256')
              .update(Buffer.from(await file.arrayBuffer()))
              .digest('hex'),
          ]
        : null,
    ),
  );
  const requestHash = createHash('sha256')
    .update(JSON.stringify([goal, ...hashes]))
    .digest('hex');
  const staged: Awaited<ReturnType<typeof stageDocumentFile>>['source'][] = [];
  try {
    return await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const created = await insertProject(tx, {
        id,
        title: trimProjectTitle(goal, 18) || '从资料开始准备',
        roleId: 'open',
        roleConfigVersion: 'pending',
        intakeGoal: goal,
      });
      if (!created) {
        const existing = await readProject(tx, id);
        if (!existing) throw new AppError('project_not_found');
        const [prior] = await db
          .select({ hash: sql<string | null>`${jobs.payload}->>'requestHash'` })
          .from(jobs)
          .where(
            and(
              eq(jobs.ownerId, ctx.ownerId),
              eq(jobs.type, intakeJobType),
              eq(jobs.idempotencyKey, ctx.ownerId + '/' + id),
            ),
          );
        if (!prior || (prior.hash ? prior.hash !== requestHash : existing.intakeGoal !== goal))
          throw new AppError('conflict');
        return;
      }
      if (!jd && targetSignal(goal, '') === 'outside') throw new AppError('internet_role_required');
      await requireAccountModelAccess(tx);
      async function attach(kind: DocumentKind, file?: File) {
        if (!file) return null;
        const { source, text } = await stageDocumentFile(tx, id, file, storage);
        staged.push(source);
        if (kind === 'job_description' && targetSignal('', text) === 'outside')
          throw new AppError('internet_role_required');
        return (await appendDocument(tx, id, kind, randomUUID(), text, source)).id;
      }
      const resumeId = await attach('resume', resume);
      const jdId = await attach('job_description', jd);
      await enqueueJob(tx, {
        type: intakeJobType,
        idempotencyKey: id,
        payload: { projectId: id, resumeId, jdId, requestHash },
        maxAttempts: 2,
      });
    });
  } catch (error) {
    for (const source of staged)
      if (!(await findMediaAsset(ctx, source.id))) await storage.delete(source.storageKey);
    throw error;
  }
}
export const intakeStatus = async (ctx: ServiceContext, id: string) =>
  (await routeRefreshStatus(ctx, id)) ?? findJobByKey(ctx, intakeJobType, id);

type IntakeProject = Pick<
  NonNullable<Awaited<ReturnType<typeof readProject>>>,
  'id' | 'intakeGoal' | 'intakeSnapshot' | 'currentResumeId' | 'currentJdId'
>;

export async function preparationWarmup(ctx: ServiceContext, project: IntakeProject) {
  if (project.intakeGoal === null || project.intakeSnapshot || !project.currentJdId)
    return undefined;
  const jd = await readDocument(ctx, project.id, 'job_description', project.currentJdId);
  return jd ? warmupCard(project.intakeGoal, jd.text) : undefined;
}

/** What the planner saved from the goal, so the learner can confirm or add it before practising. */
export async function intakeDocuments(ctx: ServiceContext, project: IntakeProject) {
  if (project.intakeGoal === null || !project.intakeSnapshot) return null;
  const { plan } = snapshotSchema.parse(project.intakeSnapshot);
  const [resume, jd] = await Promise.all([
    project.currentResumeId && readDocument(ctx, project.id, 'resume', project.currentResumeId),
    project.currentJdId && readDocument(ctx, project.id, 'job_description', project.currentJdId),
  ]);
  return intakeDocumentStatus({
    goal: project.intakeGoal,
    excerpts: { resume: plan.resumeExcerpt, job_description: plan.jdExcerpt },
    current: { resume: resume || null, job_description: jd || null },
  });
}

/** The goal text to start a document from, without the excerpt saved as the other document. */
export function goalDocumentDraft(project: IntakeProject, kind: DocumentKind) {
  if (!project.intakeGoal) return null;
  const plan = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot).plan : null;
  const other = kind === 'resume' ? plan?.jdExcerpt : plan?.resumeExcerpt;
  return goalRemainder(project.intakeGoal, [other ?? null]) || null;
}
export async function retryIntake(ctx: ServiceContext, id: string) {
  const job = await intakeStatus(ctx, projectIdSchema.parse(id));
  if (!job) throw new AppError('not_found');
  await retryFailedJob(ctx, intakeJobType, job.id);
}

const draftCheckpoint = z.strictObject({
  draft: intakeDraftSchema,
  model: z.string(),
  promptRef: z.string(),
});

export function createIntakeHandler(
  generate?: typeof generateStructured,
  progressive = false,
): JobHandler {
  return async (execution) => {
    const { ctx, job, signal, checkpoint } = execution;
    const { projectId, resumeId, jdId, refresh } = payloadSchema.parse(job.payload);
    const project = await readProject(ctx, projectId);
    if (!project || project.intakeGoal === null) throw new JobFailure('intake_missing', false);
    const saved = { step: 'saved', state: { projectId } };
    const done = { ...saved, status: 'succeeded' as const };
    const obsolete = (current: NonNullable<typeof project>) =>
      current.currentResumeId !== resumeId ||
      current.currentJdId !== jdId ||
      (refresh
        ? current.roleConfigVersion === projectPlanVersion(job.id)
        : !!current.intakeSnapshot);
    if (obsolete(project)) return done;
    // A replacement JD defines a new target. Never feed pasted documents back as
    // applicant facts after they were replaced. Without a JD keep the user's short goal.
    const original = project.intakeSnapshot
      ? snapshotSchema.parse(project.intakeSnapshot).plan
      : null;
    const goal = refresh
      ? jdId
        ? ''
        : goalRemainder(project.intakeGoal, [
            original?.jdExcerpt ?? null,
            original?.resumeExcerpt ?? null,
          ])
      : project.intakeGoal;

    const callContext = { ...ctx, related: { type: 'project', id: projectId } };
    async function inputs() {
      const [resume, jd] = await Promise.all([
        resumeId ? readDocument(ctx, projectId, 'resume', resumeId) : null,
        jdId ? readDocument(ctx, projectId, 'job_description', jdId) : null,
      ]);
      return { goal, resume: resume?.text ?? '', jd: jd?.text ?? '' };
    }
    const input = await inputs();
    const target = targetSignal(input.goal, input.jd);
    if (
      target === 'outside' ||
      (target === 'unknown' && !(await confirmInternetTarget(input, callContext, signal, generate)))
    )
      throw new JobFailure('internet_role_required', false);
    async function planRoute() {
      await checkpoint({ step: 'planning', state: {} });
      const call = await draftIntake(input, callContext, signal, generate);
      const state = {
        draft: call.output,
        model: call.responseModel ?? call.requestedModel,
        promptRef: call.promptRef,
      };
      await checkpoint({ step: 'matching', state });
      return state;
    }
    const roles = await Promise.all((await listRoleIds()).map((id) => loadRoleConfig(id)));
    const legacy = async (): Promise<Snapshot> => {
      const locked = job.step === 'matching' ? draftCheckpoint.parse(job.state) : await planRoute();
      const {
        plan: draft,
        bank,
        model,
        promptRef,
      } = await matchIntake(locked.draft, roles, callContext, signal, generate);
      const plan = refresh ? reviseIntakePlan(draft, project, job.id) : draft;
      return {
        plan,
        bank,
        model: locked.model,
        promptRef: locked.promptRef,
        matching: { model, promptRef },
      };
    };
    const snapshot =
      progressive && job.step !== 'matching'
        ? await planSections(execution, project, input, roles, generate)
        : await legacy();
    const { plan, bank, sections } = snapshot;
    if (internetRole(plan.roleName) === 'outside')
      throw new JobFailure('internet_role_required', false);
    snapshot.internetTarget = 'v1';
    const { role } = projectCurriculum(plan, bank, projectId);
    await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const lockedProject = await readProject(tx, projectId, true);
      if (!lockedProject) throw new JobFailure('intake_missing', false);
      if (obsolete(lockedProject)) return;
      await checkpoint(saved, db);
      if (refresh) await archiveProjectRoute(tx, lockedProject);
      // Keep explicit electives on a routine edit. A different target with no common
      // topics starts with a clean selection, leaving the old choices in the archive.
      const previousTitles = new Set(
        original?.areas.flatMap((area) => area.topics.map((topic) => topic.title)),
      );
      const changedTarget =
        refresh &&
        original &&
        original.roleName !== plan.roleName &&
        !plan.areas.some((area) => area.topics.some((topic) => previousTitles.has(topic.title)));
      await db
        .update(projects)
        .set({
          intakeSnapshot: encodeSnapshot(snapshot),
          ...(changedTarget && { materialTopics: [] }),
          title: plan.title,
          roleId: role.roleId,
          roleLabel: role.name,
          roleConfigVersion: role.version,
        })
        .where(projectScope(ctx.ownerId, projectId));
      const current = await readProject(tx, projectId);
      const saveExcerpt = async (
        kind: 'resume' | 'job_description',
        id: string | null | undefined,
        quote: string | null,
      ) =>
        id ?? (quote ? (await appendDocument(tx, projectId, kind, randomUUID(), quote)).id : null);
      const rid = await saveExcerpt(
        'resume',
        current?.currentResumeId,
        refresh ? null : plan.resumeExcerpt,
      );
      const jid = await saveExcerpt(
        'job_description',
        current?.currentJdId,
        refresh ? null : plan.jdExcerpt,
      );
      if (sections) {
        if (sections.resumeId !== rid || sections.jdId !== jid) {
          sections.resumeId = rid;
          sections.jdId = jid;
          await db
            .update(projects)
            .set({ intakeSnapshot: encodeSnapshot(snapshot) })
            .where(projectScope(ctx.ownerId, projectId));
        }
        await queueSection(tx, projectId, sections);
      } else if (rid && jid)
        await requestPreparation(tx, projectId, {
          resumeId: rid,
          jdId: jid,
          roleConfigVersion: role.version,
        });
    });
    return done;
  };
}
