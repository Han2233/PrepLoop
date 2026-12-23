import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { sessionMinutes } from '../../lib/interview-session';
import type { IntakePlan } from '../agents/planner/intake';
import { growPractice } from '../agents/planner/practice-growth';
import type { generateStructured } from '../ai';
import { practicedRouteSkills } from '../db/repositories/interview-practice';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { projectScope, readProject } from '../db/repositories/projects';
import { projects } from '../db/schema';
import { attachPublicEvidence } from '../domain/interview-depth';
import { growthTargets, missingQuestions, type PracticeSeed } from '../domain/practice-growth';
import type { InterviewState } from '../domain/interview-state';
import { AppError } from '../errors';
import type { JobHandler } from '../jobs/worker';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import {
  isInternetSnapshot,
  encodeSnapshot,
  projectCurriculum,
  snapshotSchema,
} from './project-role';
import { callRef } from './section-outline';

export const growthJobType = 'planner.grow_practice';

const payload = z.strictObject({
  projectId: z.uuid(),
  generationId: z.uuid(),
  batch: z.int().nonnegative(),
});
async function active(ctx: ServiceContext, projectId: string, generationId?: string, lock = false) {
  const project = await readProject(ctx, projectId, lock);
  if (!project) throw new AppError('project_not_found');
  if (!project.intakeSnapshot) return null;
  const snapshot = snapshotSchema.parse(project.intakeSnapshot);
  if (!isInternetSnapshot(snapshot)) {
    if (lock && generationId && snapshot.sections?.generationId === generationId)
      throw new AppError('internet_role_required');
    return null;
  }
  const sections = snapshot.sections;
  if (
    !sections ||
    sections.audit !== 'ready' ||
    sections.items.some((s) => s.status !== 'ready') ||
    sections.jdId !== project.currentJdId ||
    sections.resumeId !== project.currentResumeId ||
    (generationId !== undefined && sections.generationId !== generationId)
  )
    return null;
  const batch = sections.growth?.batch ?? 0;
  const key = [projectId, sections.generationId, batch].join('/');
  return { snapshot, sections, batch, key, projectId };
}
type Active = NonNullable<Awaited<ReturnType<typeof active>>>;
function pool({ snapshot, sections, projectId }: Active) {
  const { role, areas } = projectCurriculum(snapshot.plan, snapshot.bank, projectId);
  const seeds: PracticeSeed[] = areas.flatMap((a, area) =>
    a.topics.flatMap((t) => {
      const spec = sections.items[area];
      if (!spec || !t.duty || !spec.duties.includes(t.duty)) return [];
      return [
        {
          area,
          core: spec.priority === 'core',
          skillId: t.skillId,
          duty: t.duty,
          title: t.title,
          exercise: t.exercise,
          format: t.format,
          criteria: t.criteria,
          angleId: t.expansion?.angleId,
        },
      ];
    }),
  );
  return { seeds, version: role.version };
}

async function enqueueBatch(
  ctx: ServiceContext,
  projectId: string,
  generationId: string,
  batch: number,
) {
  const id = await enqueueJob(ctx, {
    type: growthJobType,
    idempotencyKey: [projectId, generationId, batch].join('/'),
    maxAttempts: 2,
    payload: { projectId, generationId, batch },
  });
  await retryFailedJob(ctx, growthJobType, id);
}

// One leased batch per route. Independent area requests wait their turn and
// coalesce by scope. The worker re-counts the shortfall before spending tokens.
async function queue(
  ctx: ServiceContext,
  current: Active,
  amount: number,
  area?: number,
  target?: number,
) {
  const { projectId, sections, batch, snapshot } = current;
  const requests = (sections.growthRequests ??= []);
  const existing = requests.find(
    (q) => q.area === area && (q.target === undefined) === (target === undefined),
  );
  if (existing && target && existing.target && target > existing.target) {
    if (existing === requests[0]) {
      const next = requests.slice(1).find((q) => q.area === area && q.target);
      if (next) next.target = Math.max(next.target!, target);
      else requests.push({ area, target, amount });
    } else existing.target = target;
  } else if (!existing) {
    requests.push({ amount, area, target });
  }
  await enqueueBatch(ctx, projectId, sections.generationId, batch);
  await ctx.db
    .update(projects)
    .set({ intakeSnapshot: encodeSnapshot(snapshot) })
    .where(projectScope(ctx.ownerId, projectId));
}
export async function requestPracticeGrowth(
  ctx: ServiceContext,
  projectId: string,
  generationId: string,
) {
  z.uuid().parse(projectId);
  z.uuid().parse(generationId);
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const current = await active(tx, projectId, generationId, true);
    if (!current) throw new AppError('conflict');
    const first = current.sections.growthRequests?.[0];
    const failed = first && (await findJobByKey(tx, growthJobType, current.key));
    if (failed?.status === 'failed' || failed?.status === 'cancelled') {
      await retryFailedJob(tx, growthJobType, failed.id);
      return;
    }
    await queue(tx, current, 6);
  });
}
export async function practiceGrowthStatus(
  ctx: ServiceContext,
  projectId: string,
  generationId: string,
): Promise<{ status: 'idle' | 'pending' | 'failed' | 'ready'; added: number } | null> {
  const current = await active(ctx, projectId, generationId);
  if (!current) return null;
  const job = await findJobByKey(ctx, growthJobType, current.key);
  if (job?.status === 'failed' || job?.status === 'cancelled')
    return { status: 'failed', added: 0 };
  if (job && job.status !== 'succeeded') return { status: 'pending', added: 0 };
  const result = current.sections.growth;
  return result ? { status: 'ready', added: result.added } : { status: 'idle', added: 0 };
}

// Run inside the transaction that archived the last independent answer. No
// generation is done on the interview path, including on a manual early finish.
export async function schedulePracticeGrowth(
  ctx: ServiceContext,
  projectId: string,
  state: InterviewState,
) {
  const { session } = state;
  if (
    !session ||
    (state.status !== 'completed' && state.status !== 'abandoned') ||
    !state.turns.some(
      (t) => t.answer && !t.skipped && !t.hintLevel && !t.recovery && !t.followUpIndex,
    ) ||
    state.guidedPractice ||
    state.retake ||
    session.round === 'hr' ||
    session.intent === 'review'
  )
    return;
  const current = await active(ctx, projectId, undefined, true);
  if (!current) return;
  const { seeds, version } = pool(current);
  if (state.roleVersion !== version || !seeds.length) return;
  const area = session.areaId
    ? current.snapshot.plan.areas.findIndex((_, i) => 'practice' + (i + 1) === session.areaId)
    : undefined;
  if (area === -1) return;
  const desired = session.minutes
    ? sessionMinutes[session.minutes]
    : Math.min(12, state.plan.length);
  const answered = await practicedRouteSkills(ctx, projectId, version);
  const amount = missingQuestions(seeds, answered, desired, area);
  if (amount > 0) await queue(ctx, current, amount, area, desired);
}

export function createPracticeGrowthHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const { projectId, generationId, batch } = payload.parse(job.payload);
    const done = { status: 'succeeded' as const, step: 'saved', state: { projectId } };
    const current = await active(ctx, projectId, generationId);
    const request = current?.sections.growthRequests?.[0];
    if (!current || batch !== current.batch || !request) return done;
    const { area, target } = request;
    const { seeds, version } = pool(current);
    const answered = await practicedRouteSkills(ctx, projectId, version);
    const amount = target ? missingQuestions(seeds, answered, target, area) : request.amount;
    const { plan } = current.snapshot;
    const added: { index: number; candidate: IntakePlan['areas'][number]['topics'][number] }[] = [];
    // Bound a refill to two small batches. Never spin until the model approves.
    for (let start = 0; start < amount; start += 6) {
      const targets = growthTargets(
        plan.roleName,
        seeds,
        answered,
        Math.min(6, amount - start),
        batch + start,
        area,
        current.sections.items.map((s) => s.jdQuote).join(' '),
      );
      if (!targets.length) break;
      const result = await growPractice(
        plan.roleName,
        targets,
        seeds,
        { ...ctx, related: { type: 'project', id: projectId } },
        signal,
        generate,
      );
      if (!result?.approved.length) break;
      for (const { target, topic, publicCard, difference } of result.approved) {
        const practiceId = (plan.bank ?? 'open') + '.practice.r' + randomUUID().replaceAll('-', '');
        const evidence =
          publicCard ??
          attachPublicEvidence(
            plan.roleName,
            target.duty,
            topic,
            current.sections.items.map((s) => s.jdQuote).join(' '),
          );
        const candidate = {
          ...topic,
          ...(evidence && { publicCard: evidence }),
          practiceId,
          catalogSkill: null,
          readyCall: callRef(result.generated),
          expansion: {
            batch: batch + 1,
            angleId: target.angle.id,
            angleVersion: target.angle.version,
            difference,
            checkedBy: callRef(result.checked),
          },
        };
        added.push({ index: target.area, candidate });
        seeds.push({
          ...topic,
          area: target.area,
          skillId: practiceId,
          core: current.sections.items[target.area]!.priority === 'core',
          angleId: target.angle.id,
        });
      }
    }
    await ctx.db.transaction(async (db) => {
      const latest = await active({ ...ctx, db }, projectId, generationId, true);
      if (!latest || latest.batch !== batch) return;
      await checkpoint({ step: 'publishing', state: { projectId, added: added.length } }, db);
      for (const { index, candidate } of added)
        latest.snapshot.plan.areas[index]!.topics.push(candidate);
      latest.sections.growth = { batch: batch + 1, added: added.length };
      latest.sections.growthRequests?.shift();
      if (latest.sections.growthRequests?.length) {
        await enqueueBatch({ ...ctx, db }, projectId, generationId, batch + 1);
      } else delete latest.sections.growthRequests;
      await db
        .update(projects)
        .set({ intakeSnapshot: encodeSnapshot(latest.snapshot) })
        .where(projectScope(ctx.ownerId, projectId));
    });
    return done;
  };
}
