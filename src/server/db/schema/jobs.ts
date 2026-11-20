import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { JobData } from '../../jobs/types';
import { idColumn, timestampColumns } from './columns';
import { ownerIdColumn } from './users';

export const jobStatus = pgEnum('job_status', [
  'queued',
  'running',
  'awaiting_user',
  'succeeded',
  'failed',
  'cancelled',
]);

export const jobs = pgTable(
  'jobs',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    type: text().notNull(),
    status: jobStatus().default('queued').notNull(),
    step: text().default('start').notNull(),
    payload: jsonb().$type<JobData>().notNull(),
    state: jsonb().$type<JobData>().default({}).notNull(),
    idempotencyKey: text().notNull(),
    attempts: integer().default(0).notNull(),
    maxAttempts: integer().default(3).notNull(),
    runAfter: timestamp({ withTimezone: true }).defaultNow().notNull(),
    lockedBy: text(),
    claimToken: uuid(),
    heartbeatAt: timestamp({ withTimezone: true }),
    lastError: text(),
    ...timestampColumns(),
  },
  (job) => [
    unique('jobs_type_idempotency_key').on(job.type, job.idempotencyKey),
    index('jobs_owner_id_idx').on(job.ownerId),
    index('jobs_queued_due_idx')
      .on(job.type, job.runAfter, job.id)
      .where(sql`${job.status} = 'queued'`),
    index('jobs_running_heartbeat_idx')
      .on(job.type, job.heartbeatAt)
      .where(sql`${job.status} = 'running'`),
    check(
      'jobs_attempt_budget',
      sql`${job.maxAttempts} > 0 AND ${job.attempts} BETWEEN 0 AND ${job.maxAttempts} AND (${job.status} <> 'queued' OR ${job.attempts} < ${job.maxAttempts})`,
    ),
    check(
      'jobs_json_objects',
      sql`jsonb_typeof(${job.payload}) = 'object' AND jsonb_typeof(${job.state}) = 'object'`,
    ),
    check(
      'jobs_lease_fields',
      sql`
    (${job.lockedBy} IS NOT NULL) = (${job.status} = 'running') AND
    (${job.heartbeatAt} IS NOT NULL) = (${job.status} = 'running') AND
    (${job.claimToken} IS NOT NULL) = (${job.status} IN ('running', 'awaiting_user'))
  `,
    ),
  ],
);
