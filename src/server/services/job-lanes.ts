import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { QueueWait } from '../../lib/job-status';
import { jobs } from '../db/schema';
import { queuePosition } from '../jobs/queue';
import type { WorkerLane } from '../jobs/worker';
import type { ServiceContext } from './context';
import { lessonJobType, lessonPrepJobType } from './lessons';
import { reviewAdvanceType } from './review-advance';
import { reviewJobType } from './reviews';
import { previewJobType } from './interview-preview';
import { interviewJobType } from './interviews';

/**
 * Interview steps have a person waiting in the page, so they get their own lane. Speculative work
 * gets its own slots and cannot block a lesson or a review. The worker and the queue notes read this together.
 */
const interactive = { name: 'interactive', types: [interviewJobType], slots: 2 };
const preview = { name: 'preview', types: [previewJobType], slots: 2 };
const background = { name: 'background', slots: 2 };
const deferTo = [interviewJobType, lessonJobType, reviewJobType];
const advance = {
  name: 'advance',
  types: [reviewAdvanceType],
  slots: 2,
  policy: { deferTo, maxRunning: 2, preferMaterial: true },
};
const preparation = {
  name: 'preparation',
  types: [lessonPrepJobType],
  slots: 1,
  policy: { deferTo, maxRunning: 1 },
};
const hidden = [...preview.types, ...advance.types, ...preparation.types];
export const workerLanes: WorkerLane[] = [interactive, preview, advance, preparation, background];
const interactiveTypes: readonly string[] = interactive.types;

/** What one of the viewer's queued jobs is waiting for, or null when it is not queued (O1-19). */
export async function queueWait(ctx: ServiceContext, jobId: string): Promise<QueueWait | null> {
  if (!z.uuid().safeParse(jobId).success) return null;
  const [job] = await ctx.db
    .select({ id: jobs.id, type: jobs.type, status: jobs.status, runAfter: jobs.runAfter })
    .from(jobs)
    .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, jobId)));
  if (!job || job.status !== 'queued' || hidden.includes(job.type)) return null;
  const asking = interactiveTypes.includes(job.type);
  const position = await queuePosition(
    ctx.db,
    job,
    asking ? { types: interactiveTypes } : { excludeTypes: [...interactiveTypes, ...hidden] },
  );
  return {
    lane: asking ? 'interactive' : 'background',
    slots: asking ? interactive.slots : background.slots,
    ...position,
  };
}
