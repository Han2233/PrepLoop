import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { QueueWait } from '../../lib/job-status';
import { jobs } from '../db/schema';
import { queuePosition } from '../jobs/queue';
import type { WorkerLane } from '../jobs/worker';
import type { ServiceContext } from './context';
import { previewJobType } from './interview-preview';
import { interviewJobType } from './interviews';

/**
 * Interview steps have a person waiting in the page, so they get their own lane. Speculative work
 * gets one separate slot and cannot block a lesson or a review. The worker and the queue notes read this together.
 */
const interactive = { name: 'interactive', types: [interviewJobType], slots: 2 };
const preview = { name: 'preview', types: [previewJobType], slots: 1 };
const background = { name: 'background', slots: 2 };
export const workerLanes: WorkerLane[] = [interactive, preview, background];
const interactiveTypes: readonly string[] = interactive.types;

/** What one of the viewer's queued jobs is waiting for, or null when it is not queued (O1-19). */
export async function queueWait(ctx: ServiceContext, jobId: string): Promise<QueueWait | null> {
  if (!z.uuid().safeParse(jobId).success) return null;
  const [job] = await ctx.db
    .select({ id: jobs.id, type: jobs.type, status: jobs.status, runAfter: jobs.runAfter })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, jobId)));
  if (!job || job.status !== 'queued' || job.type === previewJobType) return null;
  const asking = interactiveTypes.includes(job.type);
  const position = await queuePosition(
    ctx.db,
    job,
    asking ? { types: interactiveTypes } : { excludeTypes: [...interactiveTypes, previewJobType] },
  );
  return {
    lane: asking ? 'interactive' : 'background',
    slots: asking ? interactive.slots : background.slots,
    ...position,
  };
}
