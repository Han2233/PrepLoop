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
  type IdlePolicy,
} from './queue';
import { JobFailure, jobTypeSchema, type JobOutcome, type JobProgress } from './types';

interface JobExecution {
  ctx: ServiceContext;
  job: Readonly<Pick<ClaimedJob, 'id' | 'type' | 'step' | 'state' | 'payload' | 'attempts'>>;
  queueMs?: number;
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
  policy?: IdlePolicy,
) {
  if (!(heartbeatIntervalMs > 0 && heartbeatIntervalMs < leaseDurationMs))
    throw new RangeError('Heartbeat interval must be shorter than the lease.');
  const job = await claimNextJob(db, workerId, [...handlers.keys()], policy);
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
      queueMs: job.queueMs,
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

/**
 * A lane owns a set of job types and claims them in its own slots, so long work in one lane
 * never delays another lane. A lane without `types` takes every type no other lane lists.
 */
export interface WorkerLane {
  name: string;
  slots: number;
  types?: readonly string[];
  policy?: IdlePolicy;
}
export interface PlannedLane {
  policy?: IdlePolicy;
  name: string;
  slots: number;
  handlers: JobHandlers;
}

/** Assign each registered handler to exactly one lane; misconfiguration fails at startup. */
export function planWorkerLanes(
  handlers: JobHandlers,
  lanes: readonly WorkerLane[],
): PlannedLane[] {
  const owner = new Map<string, string>();
  const names = new Set<string>();
  let rest: string | undefined;
  for (const lane of lanes) {
    if (!lane.name.trim() || names.has(lane.name))
      throw new Error('Worker lanes need unique names.');
    names.add(lane.name);
    if (!Number.isInteger(lane.slots) || lane.slots < 1)
      throw new RangeError('Worker lane ' + lane.name + ' needs at least one slot.');
    if (!lane.types) {
      if (rest) throw new Error('Only one worker lane may take the remaining job types.');
      rest = lane.name;
      continue;
    }
    for (const name of lane.types) {
      const type = jobTypeSchema.parse(name);
      if (!handlers.has(type)) throw new Error('Worker lane lists an unregistered job: ' + type);
      if (owner.has(type)) throw new Error('Job type is assigned to two lanes: ' + type);
      owner.set(type, lane.name);
    }
  }
  for (const type of handlers.keys()) {
    if (owner.has(type)) continue;
    if (!rest) throw new Error('Job type has no worker lane: ' + type);
    owner.set(type, rest);
  }
  return lanes.map(({ name, slots }) => ({
    name,
    slots,
    handlers: new Map([...handlers].filter(([type]) => owner.get(type) === name)),
  }));
}

async function claimLoop(
  db: AppDatabase,
  lane: string,
  policy: IdlePolicy | undefined,
  handlers: JobHandlers,
  signal: AbortSignal,
) {
  const workerId = randomUUID();
  let activeUntil = 0;
  while (!signal.aborted) {
    try {
      if (await runNextJob(db, workerId, handlers, undefined, policy)) {
        if (lane === 'interactive' || lane === 'preview') activeUntil = Date.now() + 30_000;
        continue;
      }
    } catch {
      activeUntil = 0;
      logEvent({ event: 'worker.unavailable', lane });
    }
    try {
      await delay(Date.now() < activeUntil ? 200 : 1000, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

/**
 * Run every lane slot concurrently. On shutdown each slot stops claiming and keeps the current
 * execution's heartbeat until it finishes. The default single slot preserves serial processing.
 */
export async function runWorker(
  db: AppDatabase,
  handlers: JobHandlers,
  signal: AbortSignal,
  lanes: readonly WorkerLane[] = [{ name: 'all', slots: 1 }],
) {
  const halt = new AbortController();
  const stop = AbortSignal.any([signal, halt.signal]);
  const loops = planWorkerLanes(handlers, lanes).flatMap((lane) =>
    Array.from({ length: lane.slots }, () =>
      claimLoop(db, lane.name, lane.policy, lane.handlers, stop).catch((error: unknown) => {
        halt.abort();
        throw error;
      }),
    ),
  );
  const failed = (await Promise.allSettled(loops)).find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}
