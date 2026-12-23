import {
  inferFormat,
  inScope,
  publicExercises,
  type DepthExercise,
} from '../domain/interview-depth';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { auditSections, expandSection, type SectionExercise } from '../agents/planner/sections';
import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import { readDocument } from '../db/repositories/project-documents';
import { readProject, projectScope } from '../db/repositories/projects';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { projects } from '../db/schema';
import { nextSection, uniqueExercises } from '../domain/section-exercises';
import { goalRemainder } from '../domain/intake-documents';
import { AppError } from '../errors';
import type { JobHandler } from '../jobs/worker';
import { JobFailure } from '../jobs/types';
import type { ServiceContext } from './context';
import { createIntakeHandler } from './project-intake';
import { requestPreparation } from './prep-checklists';
import { isInternetSnapshot, encodeSnapshot, snapshotSchema } from './project-role';
import {
  callRef,
  queueSection,
  sectionKey,
  sectionJobType,
  type Progress,
  type Snapshot,
} from './section-outline';

export { sectionJobType };
export const createProgressiveIntakeHandler = (generate?: typeof generateStructured) =>
  createIntakeHandler(generate, true);

const payloadSchema = z.strictObject({
  projectId: z.uuid(),
  generationId: z.uuid(),
  sequence: z.int().nonnegative(),
});
type Target = Omit<z.infer<typeof payloadSchema>, 'sequence'> & { sequence?: number };

async function current(ctx: ServiceContext, { projectId, generationId, sequence }: Target) {
  const project = await readProject(ctx, projectId, true);
  if (!project) throw new AppError('project_not_found');
  if (!project.intakeSnapshot) return null;
  const snapshot = snapshotSchema.parse(project.intakeSnapshot);
  if (!isInternetSnapshot(snapshot)) return null;
  const progress = snapshot.sections;
  if (
    !progress ||
    progress.generationId !== generationId ||
    (sequence !== undefined && sequence !== progress.sequence) ||
    progress.resumeId !== project.currentResumeId ||
    progress.jdId !== project.currentJdId
  )
    return null;
  return { project, snapshot, progress };
}

async function publish(ctx: ServiceContext, id: string, snapshot: Snapshot) {
  await ctx.db
    .update(projects)
    .set({ intakeSnapshot: encodeSnapshot(snapshot) })
    .where(projectScope(ctx.ownerId, id));
}

// A worker killed on its last lease cannot record an item failure in the snapshot.
export async function sectionQueueStopped(
  ctx: ServiceContext,
  projectId: string,
  progress: Progress | undefined,
) {
  if (
    !progress ||
    !(
      canAudit(progress) ||
      progress.items.some((i) => i.status === 'pending' || i.status === 'running')
    )
  )
    return false;
  const job = await findJobByKey(ctx, sectionJobType, sectionKey(projectId, progress));
  return job?.status === 'failed' || job?.status === 'cancelled';
}

// A request changes the order of the remaining queue, never an in-flight call.
export async function requestSection(
  ctx: ServiceContext,
  projectId: string,
  generationId: string,
  index: number,
) {
  z.uuid().parse(projectId);
  z.uuid().parse(generationId);
  z.int().min(-2).max(7).parse(index);
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const active = await current(tx, { projectId, generationId });
    if (!active) return;
    const { snapshot, progress } = active;
    if (index === -2) {
      if (!(await sectionQueueStopped(tx, projectId, progress))) return;
    } else if (index === -1) {
      if (progress.audit !== 'failed') return;
      progress.audit = 'pending';
    } else {
      const item = progress.items[index];
      if (!item || item.status === 'ready' || item.status === 'running') return;
      item.status = 'pending';
      item.requested = true;
    }
    await publish(tx, projectId, snapshot);
    const jobId = await queueSection(tx, projectId, progress);
    await retryFailedJob(tx, sectionJobType, jobId);
  });
}

function canAudit(progress: Progress) {
  return (
    progress.items.every((item) => item.status === 'ready') &&
    (progress.audit === 'pending' || progress.audit === 'running')
  );
}

type Active = NonNullable<Awaited<ReturnType<typeof current>>>;
async function build(
  ctx: ServiceContext,
  { project, snapshot, progress }: Active,
  index: number,
  signal: AbortSignal,
  generate?: typeof generateStructured,
) {
  const { plan } = snapshot;
  const [resume, jd] = await Promise.all([
    progress.resumeId ? readDocument(ctx, project.id, 'resume', progress.resumeId) : null,
    progress.jdId ? readDocument(ctx, project.id, 'job_description', progress.jdId) : null,
  ]);
  const spec = progress.items[index];
  const prior = plan.areas.flatMap((a) => a.topics);
  const input = {
    roleName: plan.roleName,
    summary: plan.summary,
    sections: progress.items.map(({ title, duties, jdQuote, resumeQuote, priority }) => ({
      title,
      duties,
      jdQuote,
      resumeQuote,
      priority,
    })),
    existing: prior.map(({ title, duty, exercise }) => ({ title, duty: duty ?? title, exercise })),
    resume: spec?.resumeQuote ?? resume?.text ?? '',
    jd: spec?.jdQuote ?? jd?.text ?? '',
  };
  const callContext = { ...ctx, related: { type: 'project', id: project.id } };
  if (index === -1) {
    const goal = !progress.includeGoal
      ? ''
      : goalRemainder(project.intakeGoal ?? '', [plan.resumeExcerpt, plan.jdExcerpt]);
    const result = await auditSections({ ...input, goal }, callContext, signal, generate);
    return {
      call: callRef(result),
      topics: uniqueExercises(
        prior,
        result.output.gaps.filter((t) => inScope(plan.roleName, t.duty, t.exercise)),
      ),
      uncertain: result.output.uncertain,
    };
  }
  const result = await expandSection({ ...input, index }, callContext, signal, generate);
  const authored = publicExercises(
    plan.roleName,
    spec!,
    prior,
    jd?.text ?? plan.jdExcerpt ?? '',
    progress.items,
  );
  const topics = uniqueExercises<SectionExercise | DepthExercise>(prior, [
    ...authored,
    ...result.output.topics.filter((t) => inScope(plan.roleName, t.duty, t.exercise)),
  ]);
  if (!topics.length && !plan.areas[index]!.topics.length) return null;
  return { call: callRef(result), topics, uncertain: [] };
}

function append(
  { snapshot, progress }: Active,
  index: number,
  result: Awaited<ReturnType<typeof build>>,
) {
  const { plan } = snapshot;
  const item = progress.items[index];
  if (item) item.status = result ? 'ready' : 'failed';
  else progress.audit = result ? 'ready' : 'failed';
  if (!result) return;
  const topics = result.topics.map((topic: SectionExercise | DepthExercise) => ({
    ...topic,
    format: topic.format ?? inferFormat(topic.exercise),
    catalogSkill: null,
    ...(!('publicCard' in topic) && { readyCall: result.call }),
    practiceId: (plan.bank ?? 'open') + '.practice.r' + randomUUID().replaceAll('-', ''),
  }));
  if (!progress.firstSkillId && topics.length) progress.firstSkillId = topics[0]!.practiceId;
  if (item) {
    plan.areas[index]!.topics.push(...topics);
  } else {
    progress.uncertain = result.uncertain;
    if (!topics.length) return;
    const title = '补充练习';
    plan.areas.push({ title, topics });
    progress.items.push({
      title,
      duties: [...new Set(topics.map((t) => t.duty))],
      priority: 'extra',
      jdQuote: null,
      resumeQuote: null,
      status: 'ready',
      requested: false,
    });
  }
}

// One job claims one section. Publish and enqueue its successor under the same
// project lock and lease. The model runs between transactions, never inside one.
export function createSectionHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, checkpoint, signal }) => {
    const target = payloadSchema.parse(job.payload);
    const { projectId } = target;
    const saved = { step: 'saved', state: { projectId } };
    const done = { ...saved, status: 'succeeded' as const };
    const claim = await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const active = await current(tx, target);
      if (!active) return null;
      const { progress, snapshot } = active;
      const index = nextSection(
        progress.items,
        snapshot.plan.areas.map((a) => a.topics.length),
      );
      if (index === -1) {
        if (!canAudit(progress)) return null;
        progress.audit = 'running';
      } else {
        const item = progress.items[index]!;
        item.status = 'running';
        item.requested = false;
      }
      await checkpoint({ step: 'expanding', state: { index } }, db);
      await publish(tx, projectId, snapshot);
      return { active, index };
    });
    if (!claim) return done;
    const { index, active } = claim;
    const result = await build(ctx, active, index, signal, generate).catch((error) => {
      if (signal.aborted || !(error instanceof ModelCallError || error instanceof AppError))
        throw error;
      return null;
    });
    const committed = await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const latest = await current(tx, target);
      if (!latest) return false;
      await checkpoint(saved, db);
      const { snapshot, progress, project } = latest;
      append(latest, index, result);
      progress.sequence++;
      await publish(tx, projectId, snapshot);
      if (progress.items.some((item) => item.status === 'pending') || canAudit(progress)) {
        await queueSection(tx, projectId, progress);
      } else if (progress.audit === 'ready' && progress.resumeId && progress.jdId) {
        await requestPreparation(tx, projectId, {
          resumeId: progress.resumeId,
          jdId: progress.jdId,
          roleConfigVersion: project.roleConfigVersion,
        });
      }
      return true;
    });
    if (committed && !result) throw new JobFailure('section_generation_failed', false);
    return done;
  };
}
