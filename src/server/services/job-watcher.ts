import { createHash } from 'node:crypto';
import { and, asc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { jobStatusSchema, type JobStatus } from '../../lib/job-status';
import { jobs } from '../db/schema';
import type { ServiceContext } from './context';

const activeJobStatuses = [
  'queued',
  'running',
  'awaiting_user',
] as const satisfies readonly JobStatus[];

const activeStatusSet: ReadonlySet<JobStatus> = new Set(activeJobStatuses);

export const jobSnapshotEntrySchema = z.object({
  id: z.uuid(),
  type: z.string(),
  status: jobStatusSchema,
  step: z.string(),
  updatedAt: z.iso.datetime(),
});
export type JobSnapshotEntry = z.infer<typeof jobSnapshotEntrySchema>;

export const ownerJobSnapshotSchema = z.object({
  fingerprint: z.string().min(1),
  activeCount: z.int().nonnegative(),
  jobs: z.array(jobSnapshotEntrySchema),
});
export type OwnerJobSnapshot = z.infer<typeof ownerJobSnapshotSchema>;

/** Deterministic SHA-256 fingerprint over sorted (id, status, step, updatedAt) tuples. */
export function computeJobFingerprint(
  entries: readonly Pick<JobSnapshotEntry, 'id' | 'status' | 'step' | 'updatedAt'>[],
): string {
  const sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const payload = JSON.stringify(
    sorted.map((entry) => [entry.id, entry.status, entry.step, entry.updatedAt]),
  );
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Snapshot of the authenticated owner's active jobs plus any job updated in the last 2 minutes
 * (so terminal transitions to succeeded/failed/cancelled immediately change the fingerprint).
 */
export async function getOwnerJobSnapshot(ctx: ServiceContext): Promise<OwnerJobSnapshot> {
  const rows = await ctx.db
    .select({
      id: jobs.id,
      type: jobs.type,
      status: jobs.status,
      step: jobs.step,
      updatedAt: jobs.updatedAt,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        or(
          inArray(jobs.status, [...activeJobStatuses]),
          gte(jobs.updatedAt, sql`statement_timestamp() - interval '2 minutes'`),
        ),
      ),
    )
    .orderBy(asc(jobs.id));

  const entries: JobSnapshotEntry[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    step: row.step,
    updatedAt: row.updatedAt.toISOString(),
  }));

  let activeCount = 0;
  for (const entry of entries) {
    if (activeStatusSet.has(entry.status)) activeCount += 1;
  }

  return {
    fingerprint: computeJobFingerprint(entries),
    activeCount,
    jobs: entries,
  };
}
