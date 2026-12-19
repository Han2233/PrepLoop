import { roleForProject } from './project-role';
import { assertRouteCurrent } from './project-refresh';
import { insertMediaAsset } from '../db/repositories/media-assets';
import { findJobByKey, retryFailedJob } from '../db/repositories/jobs';
import { readProject } from '../db/repositories/projects';
import { findRecording, insertUploadedInterview } from '../db/repositories/recordings';
import { correctionView } from './transcript-correction';
import { type mediaAssets, transcripts } from '../db/schema';
import { createInterviewState } from '../domain/interview-state';
import { getEnv } from '../env';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { enqueueJob, getJobStatus } from './jobs';

export const transcriptionJobType = 'recording.transcribe';
export async function publishRecording(
  ctx: ServiceContext,
  interviewId: string,
  asset: Omit<typeof mediaAssets.$inferInsert, 'ownerId'> & { id: string },
) {
  const project = await readProject(ctx, asset.projectId);
  if (!project) throw new AppError('project_not_found');
  const role = await roleForProject(project);
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const existing = await findRecording(tx, project.id, interviewId);
    if (existing) return replayRecording(interviewId, asset.sha256, existing);
    await assertRouteCurrent(tx, project);
    const created = await insertUploadedInterview(tx, {
      id: interviewId,
      projectId: project.id,
      resumeId: project.currentResumeId,
      jdId: project.currentJdId,
      state: { ...createInterviewState(role, [], 0), status: 'completed' },
    });
    if (!created) {
      const existing = await findRecording(tx, project.id, interviewId);
      if (!existing) throw new AppError('not_found');
      return replayRecording(interviewId, asset.sha256, existing);
    }
    await insertMediaAsset(tx, { ...asset, interviewId });
    await db.insert(transcripts).values({
      ownerId: ctx.ownerId,
      projectId: project.id,
      interviewId,
      mediaAssetId: asset.id,
      status: 'queued',
      provider: getEnv().SPEECH_PROVIDER,
    });
    await enqueueJob(tx, {
      type: transcriptionJobType,
      idempotencyKey: interviewId,
      payload: { projectId: project.id, interviewId },
    });
    return { interviewId, id: asset.id, sizeBytes: asset.sizeBytes, mimeType: asset.mimeType };
  });
}

function replayRecording(
  interviewId: string,
  sha256: string,
  existing: NonNullable<Awaited<ReturnType<typeof findRecording>>>,
) {
  if (existing.sha256 !== sha256) throw new AppError('conflict');
  return {
    interviewId,
    id: existing.mediaAssetId,
    sizeBytes: existing.sizeBytes,
    mimeType: existing.mimeType,
  };
}

export async function recordingView(
  ctx: ServiceContext,
  projectId: string,
  interviewId: string,
  revisionId?: string,
) {
  const [project, recording, task] = await Promise.all([
    readProject(ctx, projectId),
    findRecording(ctx, projectId, interviewId),
    findJobByKey(ctx, transcriptionJobType, interviewId),
  ]);
  if (!project || !recording || !task) return null;
  const job = await getJobStatus(ctx, task.id);
  if (!job) return null;
  const version =
    recording.status === 'ready'
      ? await correctionView(ctx, projectId, interviewId, recording.id, revisionId)
      : null;
  if (revisionId && !version) return null;
  return {
    projectTitle: project.title,
    assetId: recording.mediaAssetId,
    ready: recording.status === 'ready',
    job:
      job.status === 'failed' && recording.status === 'submitting'
        ? { ...job, lastError: 'asr_submission_unknown' }
        : job,
    version,
    speech: version?.rows ?? [],
    canRetry:
      job.status === 'failed' &&
      recording.status !== 'submitting' &&
      !['asr_failed', 'recording_missing', 'invalid_recording', 'normalized_too_large'].includes(
        job.lastError ?? '',
      ),
  };
}

export async function retryRecording(ctx: ServiceContext, projectId: string, interviewId: string) {
  const view = await recordingView(ctx, projectId, interviewId);
  if (!view) throw new AppError('not_found');
  if (view.canRetry) await retryFailedJob(ctx, transcriptionJobType, view.job.id);
}
