import { createHash } from 'node:crypto';
import { z } from 'zod';
import { plannerPrompt } from '../agents/planner/prompts';
import { roleForProject, snapshotSchema, isInternetSnapshot } from './project-role';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { readPrepChecklist, type ChecklistBasis } from '../db/repositories/prep-checklists';
import { readProject } from '../db/repositories/projects';
import { readSkillObservations } from '../db/repositories/skill-observations';
import {
  deriveSkillProgress,
  demonstratedAnswer,
  isVerifiedGap,
  reviewedRetakeAnswer,
} from '../domain/skill-status';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export const prepJobType = 'planner.prepare';
export const basisSchema = z.strictObject({
  projectId: z.uuid(),
  resumeId: z.uuid(),
  jdId: z.uuid(),
  roleConfigVersion: z.string().min(1),
  promptVersion: z.string().min(1),
});
type Project = NonNullable<Awaited<ReturnType<typeof readProject>>>;

function currentBasis(project: Project, roleVersion?: string): ChecklistBasis | null {
  if (!project.currentResumeId || !project.currentJdId || !roleVersion) return null;
  return {
    projectId: project.id,
    resumeId: project.currentResumeId,
    jdId: project.currentJdId,
    roleConfigVersion: roleVersion,
    promptVersion: plannerPrompt.version,
  };
}

function basisKey(basis: ChecklistBasis) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        basis.projectId,
        basis.resumeId,
        basis.jdId,
        basis.roleConfigVersion,
        basis.promptVersion,
      ]),
    )
    .digest('hex');
}

export async function preparationView(ctx: ServiceContext, project: Project, roleVersion?: string) {
  const basis = currentBasis(project, roleVersion);
  // A worker commits the list before acknowledging success. Read in this order so that
  // a successful status cannot be paired with a list snapshot taken before that commit.
  const job = basis ? await findJobByKey(ctx, prepJobType, basisKey(basis)) : null;
  const checklist = await readPrepChecklist(ctx, project.id, { current: basis ?? undefined });
  const isCurrent =
    !!basis &&
    !!checklist &&
    checklist.resumeId === basis.resumeId &&
    checklist.jdId === basis.jdId &&
    checklist.roleConfigVersion === basis.roleConfigVersion &&
    checklist.promptVersion === basis.promptVersion;
  if (!checklist) return { checklist: null, job, isCurrent };
  const observations = await readSkillObservations(
    ctx,
    project.id,
    checklist.items.map((item) => item.skillId),
  );
  const items = checklist.items.map((item) => ({
    ...item,
    progress: deriveSkillProgress(observations.filter((entry) => entry.skillId === item.skillId)),
  }));
  return { checklist: { ...checklist, items }, job, isCurrent };
}

export async function skillLearningView(
  ctx: ServiceContext,
  projectId: string,
  checklistId: string,
  skillId: string,
) {
  const project = await readProject(ctx, projectId);
  if (!project) return null;
  const checklist = await readPrepChecklist(ctx, projectId, { id: checklistId });
  const item = checklist?.items.find((item) => item.skillId === skillId);
  if (!checklist || !item) return null;
  const observations = await readSkillObservations(ctx, projectId, [skillId]);
  const progress = deriveSkillProgress(observations);
  const activity = observations
    .flatMap<{ id: string; date: Date; label: string; summary: string; quote: string | null }>(
      (entry) => {
        const record = { id: entry.id, date: entry.createdAt, summary: entry.summary };
        if (entry.kind === 'answer_evidence') {
          const answer = demonstratedAnswer(entry);
          return answer ? [{ ...record, label: '回答证据', quote: answer.quote }] : [];
        }
        if (isVerifiedGap(entry))
          return [{ ...record, label: '已核验的反馈', quote: entry.answerEvidence?.quote ?? null }];
        if (entry.kind === 'lesson_completed' && entry.sourceType === 'lesson')
          return [{ ...record, label: '完成学习', quote: null }];
        const retake = reviewedRetakeAnswer(entry);
        return retake ? [{ ...record, label: '复测复盘记录', quote: retake.quote }] : [];
      },
    )
    .reverse();
  const { resumeId, jdId, resumeVersion, jdVersion } = checklist;
  return {
    projectTitle: project.title,
    versions: { resumeId, jdId, resumeVersion, jdVersion },
    item,
    progress,
    activity,
  };
}

export async function requestPreparation(
  ctx: ServiceContext,
  projectId: string,
  expected: Pick<ChecklistBasis, 'resumeId' | 'jdId' | 'roleConfigVersion'>,
  retryId?: string,
) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('project_not_found');
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  if (snapshot && !isInternetSnapshot(snapshot)) throw new AppError('internet_role_required');
  const progress = snapshot?.sections;
  if (progress && progress.audit !== 'ready') throw new AppError('conflict');
  const role = await roleForProject(project);
  const basis = currentBasis(project, role.version);
  if (!basis) throw new AppError('prep_missing_documents');
  if (
    basis.resumeId !== expected.resumeId ||
    basis.jdId !== expected.jdId ||
    basis.roleConfigVersion !== expected.roleConfigVersion
  )
    throw new AppError('conflict');
  const id = await enqueueJob(ctx, {
    type: prepJobType,
    idempotencyKey: basisKey(basis),
    payload: { ...basis },
    maxAttempts: 2,
  });
  if (retryId === id) await retryFailedJob(ctx, prepJobType, id);
  return id;
}
