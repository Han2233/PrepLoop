import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { AppDatabase } from '../db/client';
import { isPersonalKeyErrorCode } from '../../lib/deepseek-key';
import { AppError } from '../errors';
import { logEvent } from '../logger';
import type { ServiceContext } from '../services/context';
import {
  claimNextJob,
  failJob,
  finishJob,
  heartbeat,
  JobLeaseLost,
  leaseDurationMs,
  saveCheckpoint,
  type ClaimedJob,
} from './queue';
import { JobFailure, jobTypeSchema, type JobOutcome, type JobProgress } from './types';

interface JobExecution {
  ctx: ServiceContext;
  job: Readonly<Pick<ClaimedJob, 'id' | 'type' | 'step' | 'state' | 'payload' | 'attempts'>>;
  signal: AbortSignal;
  checkpoint: (progress: JobProgress, transaction?: AppDatabase) => Promise<void>;
}
export type JobHandler = (execution: JobExecution) => Promise<JobOutcome>;
export type JobHandlers = ReadonlyMap<string, JobHandler>;

export function registerJobHandlers(
  entries: ReadonlyArray<readonly [string, JobHandler]>,
): JobHandlers {
  const handlers = new Map<string, JobHandler>();
  for (const [name, handler] of entries) {
    const type = jobTypeSchema.parse(name);
    if (handlers.has(type)) throw new Error('Duplicate job handler: ' + type);
    handlers.set(type, handler);
  }
  return handlers;
}

async function renewLease(
  db: AppDatabase,
  job: ClaimedJob,
  stop: AbortSignal,
  execution: AbortController,
  intervalMs: number,
) {
  try {
    while (!stop.aborted) {
      await delay(intervalMs, undefined, { signal: stop });
      await heartbeat(db, job);
    }
  } catch (error) {
    if (!stop.aborted) execution.abort(error);
  }
}

export async function runNextJob(
  db: AppDatabase,
  workerId: string,
  handlers: JobHandlers,
  heartbeatIntervalMs = leaseDurationMs / 3,
) {
  if (!(heartbeatIntervalMs > 0 && heartbeatIntervalMs < leaseDurationMs))
    throw new RangeError('Heartbeat interval must be shorter than the lease.');
  const job = await claimNextJob(db, workerId, [...handlers.keys()]);
  if (!job) return false;
  const stop = new AbortController();
  const execution = new AbortController();
  const renewing = renewLease(db, job, stop.signal, execution, heartbeatIntervalMs);
  try {
    const handler = handlers.get(job.type);
    if (!handler) throw new JobFailure('handler_unavailable', true);
    const outcome = await handler({
      ctx: { db, ownerId: job.ownerId },
      job: {
        id: job.id,
        type: job.type,
        step: job.step,
        state: job.state,
        payload: job.payload,
        attempts: job.attempts,
      },
      signal: execution.signal,
      checkpoint: (progress, transaction = db) => {
        execution.signal.throwIfAborted();
        return saveCheckpoint(transaction, job, progress);
      },
    });
    execution.signal.throwIfAborted();
    await finishJob(db, job, outcome);
  } catch (error) {
    const reason = execution.signal.aborted ? execution.signal.reason : error;
    if (reason instanceof JobLeaseLost) return true;
    if (execution.signal.aborted) throw reason;
    const failure =
      error instanceof JobFailure
        ? error
        : error instanceof AppError && isPersonalKeyErrorCode(error.code)
          ? new JobFailure(error.code, false)
          : new JobFailure('execution_error', true);
    try {
      await failJob(db, job, failure);
    } catch (writeError) {
      if (!(writeError instanceof JobLeaseLost)) throw writeError;
    }
  } finally {
    stop.abort();
    await renewing;
  }
  return true;
}

/** Stop claiming on shutdown and keep the current execution's heartbeat until it finishes. */
export async function runWorker(db: AppDatabase, handlers: JobHandlers, signal: AbortSignal) {
  const workerId = randomUUID();
  while (!signal.aborted) {
    try {
      if (await runNextJob(db, workerId, handlers)) continue;
    } catch {
      logEvent({ event: 'worker.unavailable' });
    }
    try {
      await delay(1000, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
