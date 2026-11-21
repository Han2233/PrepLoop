import { z } from 'zod';

const jobDataSchema = z.record(z.string(), z.json());
export type JobData = z.infer<typeof jobDataSchema>;

export const jobTypeSchema = z.string().trim().min(1).max(64);
export const enqueueJobSchema = z.strictObject({
  type: jobTypeSchema,
  idempotencyKey: z.string().min(1).max(256),
  payload: jobDataSchema,
  maxAttempts: z.int32().positive().optional(),
});
export type EnqueueJobInput = z.input<typeof enqueueJobSchema>;

export const jobProgressSchema = z.strictObject({
  step: z.string().trim().min(1).max(128),
  state: jobDataSchema,
});
export type JobProgress = z.infer<typeof jobProgressSchema>;

export const jobOutcomeSchema = z.union([
  jobProgressSchema.extend({ status: z.enum(['succeeded', 'awaiting_user']) }),
  jobProgressSchema.extend({ status: z.literal('queued'), delaySeconds: z.int().min(1).max(300) }),
]);
export type JobOutcome = z.infer<typeof jobOutcomeSchema>;

/** Only stable application error codes are persisted or shown by the status service. */
export class JobFailure extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(
      z
        .string()
        .regex(/^[a-z][a-z0-9_]{0,63}$/)
        .parse(code),
    );
  }
}
