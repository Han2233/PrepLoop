import {
  attachPublicEvidence,
  inferFormat,
  inScope,
  incidentalDuty,
  publicExercises,
  roleFoundationExercises,
  roleFoundationTitle,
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

function missingSectionDuties(
  roleName: string,
  duties: readonly string[],
  topics: readonly { duty?: string }[],
) {
  return duties.filter(
    (duty) => !incidentalDuty(roleName, duty) && !topics.some((topic) => topic.duty === duty),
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
  const jobDescription = jd?.text ?? plan.jdExcerpt ?? '';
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
    resume: spec ? (spec.resumeQuote ?? '') : (resume?.text ?? ''),
    jd: spec?.jdQuote ?? jd?.text ?? '',
  };
  const callContext = { ...ctx, related: { type: 'project', id: project.id } };
  if (index === -1) {
    const goal = !progress.includeGoal
      ? ''
      : goalRemainder(project.intakeGoal ?? '', [plan.resumeExcerpt, plan.jdExcerpt]);
    const foundation = roleFoundationExercises(plan.roleName, jobDescription, prior);
    const result = await auditSections(
      {
        ...input,
        goal,
        existing: [
          ...input.existing,
          ...foundation.map(({ title, duty, exercise }) => ({ title, duty, exercise })),
        ],
      },
      callContext,
      signal,
      generate,
    );
    return {
      call: callRef(result),
      topics: uniqueExercises<SectionExercise | DepthExercise>(prior, [
        ...foundation,
        ...result.output.gaps.filter((t) => inScope(plan.roleName, t.duty, t.exercise)),
      ]),
      uncertain: result.output.uncertain,
      jobDescription,
    };
  }
  const authored = publicExercises(plan.roleName, spec!, prior, jobDescription, progress.items);
  // The same batch also publishes curated questions. Let the author see them before drafting.
  const existingTopics = plan.areas[index]!.topics;
  const accepted = <T extends SectionExercise | DepthExercise>(topics: T[]) =>
    uniqueExercises(
      prior,
      topics.filter((t) => inScope(plan.roleName, t.duty, t.exercise)),
    );
  const missing = (topics: readonly { duty?: string }[]) =>
    missingSectionDuties(plan.roleName, spec!.duties, [...existingTopics, ...topics]);
  // Each dynamic exercise retains the invocation that actually produced it.
  const trace = (result: Awaited<ReturnType<typeof expandSection>>) =>
    result.output.topics.map((topic) => ({ ...topic, readyCall: callRef(result) }));
  const expand = (
    topics: readonly { title: string; duty?: string; exercise: string }[],
    missingDuties?: string[],
  ) =>
    expandSection(
      {
        ...input,
        index,
        missingDuties,
        existing: [
          ...input.existing,
          ...topics.map(({ title, duty, exercise }) => ({ title, duty: duty ?? title, exercise })),
        ],
      },
      callContext,
      signal,
      generate,
    );
  let topics: (SectionExercise | DepthExercise | ReturnType<typeof trace>[number])[];
  try {
    const result = await expand(authored);
    topics = accepted([...authored, ...trace(result)]);
  } catch (error) {
    if (signal.aborted || !(error instanceof ModelCallError) || error.code !== 'invalid_schema')
      throw error;
    // In this case ask for a focused repair instead of replaying the same broad question request.
    topics = accepted(authored);
    if (!missing(topics).length) throw error;
  }
  const needed = missing(topics);
  if (needed.length) {
    const repair = await expand(topics, needed);
    topics = accepted([...topics, ...trace(repair)]);
    if (missing(topics).length) return null;
  }
  if (!topics.length && !existingTopics.length) return null;
  return { call: null, topics, uncertain: [], jobDescription };
}

function append(
  { snapshot, progress }: Active,
  index: number,
  result: Awaited<ReturnType<typeof build>>,
  candidates: NonNullable<Awaited<ReturnType<typeof build>>>['topics'],
) {
  const { plan } = snapshot;
  const item = progress.items[index];
  if (item)
    item.status =
      result && (candidates.length || plan.areas[index]!.topics.length) ? 'ready' : 'failed';
  else progress.audit = result ? 'ready' : 'failed';
  if (!result) return;
  const topics = candidates.map((topic) => {
    const authored = 'publicCard' in topic;
    const card = authored
      ? topic.publicCard
      : attachPublicEvidence(plan.roleName, topic.duty, topic, result.jobDescription);
    return {
      ...topic,
      format: topic.format ?? inferFormat(topic.exercise),
      catalogSkill: null,
      ...(card && { publicCard: card }),
      ...(!authored && {
        readyCall: 'readyCall' in topic ? topic.readyCall : (result.call ?? undefined),
      }),
      practiceId: (plan.bank ?? 'open') + '.practice.r' + randomUUID().replaceAll('-', ''),
    };
  });
  if (!progress.firstSkillId && topics.length) progress.firstSkillId = topics[0]!.practiceId;
  if (item) {
    plan.areas[index]!.topics.push(...topics);
  } else {
    progress.uncertain = result.uncertain;
    if (!topics.length) return;
    const foundationTopics = topics.filter((topic) => !topic.readyCall);
    const gapTopics = topics.filter((topic) => topic.readyCall);
    const addArea = (title: string, additions: typeof topics) => {
      if (!additions.length) return;
      plan.areas.push({ title, topics: additions });
      progress.items.push({
        title,
        duties: [...new Set(additions.map((t) => t.duty))],
        priority: 'extra',
        jdQuote: null,
        resumeQuote: null,
        status: 'ready',
        requested: false,
      });
    };
    // A seven-part outline leaves a single supplemental slot with a four-duty limit.
    if (plan.areas.length === 7 && gapTopics.length) {
      const duties = new Set(gapTopics.map((topic) => topic.duty));
      const extra = foundationTopics.filter((topic) => {
        if (!duties.has(topic.duty) && duties.size === 4) return false;
        duties.add(topic.duty);
        return true;
      });
      addArea('补充练习', [...gapTopics, ...extra]);
    } else {
      addArea(roleFoundationTitle, foundationTopics);
      addArea('补充练习', gapTopics);
    }
  }
}

// One lease owns up to two independent sections. Each publishes against the latest snapshot.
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
      const counts = snapshot.plan.areas.map((a) => a.topics.length);
      const remaining = progress.items.map((item) => ({ ...item }));
      const indices: number[] = [];
      // If no question is usable yet, let the first ready section set the path for subsequent work.
      const parallelism = counts.some((count) => count > 0) ? 2 : 1;
      for (let slot = 0; slot < parallelism; slot++) {
        const index = nextSection(remaining, counts);
        if (index === -1) break;
        indices.push(index);
        remaining[index]!.status = 'ready';
        progress.items[index]!.status = 'running';
        progress.items[index]!.requested = false;
      }
      if (!indices.length && canAudit(progress)) {
        progress.audit = 'running';
        indices.push(-1);
      }
      if (indices.length) {
        await checkpoint({ step: 'expanding', state: { indices } }, db);
        await publish(tx, projectId, snapshot);
      }
      return { active, indices };
    });
    if (!claim) return done;
    const { indices, active } = claim;
    const runSection = async (
      index: number,
      input: Active,
      retryDuplicate: boolean,
    ): Promise<boolean> => {
      const result = await build(ctx, input, index, signal, generate).catch((error) => {
        if (signal.aborted || !(error instanceof ModelCallError || error instanceof AppError))
          throw error;
        return null;
      });
      const outcome = await ctx.db.transaction(async (db) => {
        const tx = { ...ctx, db };
        const latest = await current(tx, target);
        if (!latest) return true;
        const candidates = uniqueExercises(
          latest.snapshot.plan.areas.flatMap((area) => area.topics),
          result?.topics ?? [],
        );
        const area = latest.snapshot.plan.areas[index];
        const item = latest.progress.items[index];
        const complete =
          index === -1 ||
          (item &&
            area &&
            (candidates.length > 0 || area.topics.length > 0) &&
            missingSectionDuties(latest.snapshot.plan.roleName, item.duties, [
              ...area.topics,
              ...candidates,
            ]).length === 0);
        if (retryDuplicate && result && !complete) return latest;
        await checkpoint({ step: 'expanding', state: { indices } }, db);
        append(latest, index, complete ? result : null, candidates);
        await publish(tx, projectId, latest.snapshot);
        return index === -1
          ? latest.progress.audit === 'ready'
          : latest.progress.items[index]?.status === 'ready';
      });
      // Another section may have published the identical decision. Use the new context once.
      return typeof outcome === 'boolean' ? outcome : runSection(index, outcome, false);
    };
    const outcomes = await Promise.allSettled(
      indices.map((index) => runSection(index, active, true)),
    );
    const failed = outcomes.find((outcome) => outcome.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    const committed = await ctx.db.transaction(async (db) => {
      const tx = { ...ctx, db };
      const latest = await current(tx, target);
      if (!latest) return false;
      await checkpoint(saved, db);
      const { snapshot, progress, project } = latest;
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
    if (committed && outcomes.some((outcome) => outcome.status === 'fulfilled' && !outcome.value))
      throw new JobFailure('section_generation_failed', false);
    return done;
  };
}
