import { z } from 'zod';
import {
  attachPublicEvidence,
  inferFormat,
  publicExercises,
  roleFoundationTitle,
} from '../domain/interview-depth';
import { warmupCard } from '../domain/preparation-warmup';
import { draftOutline, outlineSchema, type SectionSpec } from '../agents/planner/sections';
import { matchIntake } from '../agents/planner/intake-match';
import type { IntakePlan } from '../agents/planner/intake';
import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import type { RoleConfig } from '../content/role-config';
import type { readProject } from '../db/repositories/projects';
import type { JobHandler } from '../jobs/worker';
import {
  bankSnapshot,
  projectCurriculum,
  snapshotSchema,
  type sectionProgressSchema,
} from './project-role';
import { enqueueJob } from './jobs';
import type { ServiceContext } from './context';

export const sectionJobType = 'planner.section';
export type Progress = z.infer<typeof sectionProgressSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;
const trace = z.strictObject({
  invocationId: z.uuid(),
  attempt: z.int().positive(),
  promptRef: z.string(),
});
const outlineCheckpoint = z.strictObject({ output: outlineSchema, model: z.string(), call: trace });
export function callRef({ invocationId, attempt, promptRef }: z.infer<typeof trace>) {
  return { invocationId, attempt, promptRef };
}

export function sectionKey(projectId: string, { generationId, sequence }: Progress) {
  return [projectId, generationId, sequence].join('/');
}

export async function queueSection(ctx: ServiceContext, projectId: string, progress: Progress) {
  const { generationId, sequence } = progress;
  return enqueueJob(ctx, {
    type: sectionJobType,
    idempotencyKey: sectionKey(projectId, progress),
    payload: { projectId, generationId, sequence },
    maxAttempts: 3,
  });
}

function sameSection(old: SectionSpec, current: SectionSpec) {
  return (
    old.title === current.title &&
    old.priority === current.priority &&
    old.jdQuote === current.jdQuote &&
    old.resumeQuote === current.resumeQuote &&
    JSON.stringify(old.duties) === JSON.stringify(current.duties)
  );
}

// Only reuse a published group when all of its cited inputs can still be verified.
// A changed document with no anchor in that group requires fresh validation.
function reconcile(plan: IntakePlan, progress: Progress, project: Project) {
  if (!project.intakeSnapshot) return;
  const previous = snapshotSchema.parse(project.intakeSnapshot);
  const old = previous.sections;
  const sameRole = previous.plan.roleName === plan.roleName && previous.plan.bank === plan.bank;
  const changes = { added: [] as string[], changed: [] as string[], removed: [] as string[] };
  const remaining = new Set(previous.plan.areas.map((_, i) => i));
  for (const [i, item] of progress.items.entries()) {
    const index = previous.plan.areas.findIndex(
      (area, j) => remaining.has(j) && area.title === item.title,
    );
    if (index < 0) {
      changes.added.push(item.title);
      continue;
    }
    remaining.delete(index);
    const prior = old?.items[index];
    if (
      !sameRole ||
      !old ||
      !prior ||
      prior.status !== 'ready' ||
      !sameSection(prior, item) ||
      (!item.jdQuote && old.jdId !== progress.jdId) ||
      (!item.resumeQuote && old.resumeId !== progress.resumeId)
    ) {
      changes.changed.push(item.title);
      continue;
    }
    plan.areas[i]!.topics = previous.plan.areas[index]!.topics;
    item.status = 'ready';
  }
  changes.removed = Array.from(remaining, (i) => previous.plan.areas[i]!.title);
  // The foundation exercise is recalculated once the new outline is audited.
  changes.removed = changes.removed.filter((title) => title !== roleFoundationTitle);
  progress.changes = changes;
}

export async function planSections(
  execution: Parameters<JobHandler>[0],
  project: Project,
  input: { goal: string; resume: string; jd: string },
  roles: RoleConfig[],
  generate?: typeof generateStructured,
) {
  const { ctx, job, checkpoint, signal } = execution;
  const callContext = { ...ctx, related: { type: 'project', id: project.id } };
  async function outline() {
    await checkpoint({ step: 'planning', state: {} });
    const call = await draftOutline(input, callContext, signal, generate);
    const state = {
      output: call.output,
      model: call.responseModel ?? call.requestedModel,
      call: callRef(call),
    };
    await checkpoint({ step: 'outline', state });
    return state;
  }
  const locked = job.step === 'outline' ? outlineCheckpoint.parse(job.state) : await outline();
  const { sections, starter, ...base } = locked.output;
  const draft = {
    ...base,
    areas: sections.map(({ title }, i) => ({ title, topics: i === 0 && starter ? [starter] : [] })),
  };
  // The optional catalog sees only a fixed outline. Its absence cannot block a valid exercise.
  const catalogSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const matched = await matchIntake(draft, roles, callContext, catalogSignal, generate).catch(
    (error) => {
      if (signal.aborted || !(error instanceof ModelCallError)) throw error;
      return null;
    },
  );
  const bank = matched?.bank ?? null;
  const starterEvidence =
    starter && attachPublicEvidence(base.roleName, starter.duty, starter, input.jd);
  const plan: IntakePlan = {
    ...base,
    bank: bank?.roleId ?? null,
    revisionId: job.id,
    areas: draft.areas.map(({ title, topics }, i) => ({
      title,
      topics: topics.map((t) => ({
        ...t,
        catalogSkill: matched?.plan.areas[i]?.topics[0]?.catalogSkill ?? null,
        format: t.format ?? inferFormat(t.exercise),
        readyCall: locked.call,
        ...(starterEvidence && { publicCard: starterEvidence }),
        practiceId: (bank?.roleId ?? 'open') + '.practice.r' + job.id.replaceAll('-', '') + 't1',
      })),
    })),
  };
  const warmup = warmupCard(input.goal, input.jd);
  // Bind the same practice shown while waiting only when the verified outline has a natural slot.
  const warmupSkill = (bank?.roleId ?? 'open') + '.practice.r' + job.id.replaceAll('-', '') + 't0';
  if (warmup) {
    for (const [index, section] of sections.entries()) {
      if (section.priority !== 'core') continue;
      const found = publicExercises(base.roleName, section, [], input.jd, sections).find(
        (topic) => topic.format === 'foundation' && topic.publicCard.id === warmup.id,
      );
      if (!found) continue;
      if (!plan.areas[index]!.topics.some((topic) => topic.exercise === found.exercise)) {
        plan.areas[index]!.topics.unshift({
          ...found,
          catalogSkill: null,
          practiceId: warmupSkill,
        });
      }
      break;
    }
  }
  const progress: Progress = {
    generationId: job.id,
    includeGoal: !!input.goal,
    sequence: 0,
    resumeId: project.currentResumeId,
    jdId: project.currentJdId,
    items: sections.map((s) => ({ ...s, status: 'pending', requested: false })),
    audit: 'pending',
    uncertain: [],
  };
  if (project.intakeSnapshot) {
    const previous = snapshotSchema.parse(project.intakeSnapshot).plan;
    plan.resumeExcerpt = previous.resumeExcerpt;
    plan.jdExcerpt = previous.jdExcerpt;
    reconcile(plan, progress, project);
  }
  const topics = projectCurriculum(plan, bank, project.id).areas.flatMap((a) => a.topics);
  const first = topics.find((topic) => topic.skillId === warmupSkill) ?? topics[0];
  if (first) progress.firstSkillId = first.skillId;
  return snapshotSchema.parse({
    plan,
    sections: progress,
    bank: bank ? bankSnapshot(bank) : null,
    model: locked.model,
    promptRef: locked.call.promptRef,
    ...(matched && { matching: { model: matched.model, promptRef: matched.promptRef } }),
  });
}
