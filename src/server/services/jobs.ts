import { z } from 'zod';
import {
  cancelActiveJob,
  findJobStatus,
  insertOrFindJob,
  requeueWaitingJob,
} from '../db/repositories/jobs';
import { enqueueJobSchema, type EnqueueJobInput } from '../jobs/types';
import type { ServiceContext } from './context';

const id = z.uuid();

export async function enqueueJob(ctx: ServiceContext, input: EnqueueJobInput) {
  return insertOrFindJob(ctx, enqueueJobSchema.parse(input));
}

export async function getJobStatus(ctx: ServiceContext, jobId: string) {
  return id.safeParse(jobId).success ? findJobStatus(ctx, jobId) : null;
}

export async function resumeJob(ctx: ServiceContext, jobId: string, waitToken: string) {
  if (!id.safeParse(jobId).success || !id.safeParse(waitToken).success) return false;
  return requeueWaitingJob(ctx, jobId, waitToken);
}

export async function cancelJob(ctx: ServiceContext, jobId: string) {
  return id.safeParse(jobId).success && cancelActiveJob(ctx, jobId);
}
