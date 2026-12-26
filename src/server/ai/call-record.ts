import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recordOwnerCall } from '../db/repositories/llm-calls';
import { AppError } from '../errors';
import type { ServiceContext } from '../services/context';
import type { LessonAuditAttempt, LessonIssueLocation } from './lesson-schema-retry';
import type { LlmPurpose } from './config';
import { estimateCostUsd, priceVersion, pricingPeriod } from './pricing';
import {
  describeError,
  ModelCallError,
  unknownUsage,
  type CallRecord,
  type ModelFrame,
  type ModelRequest,
  type ModelTransport,
} from './types';

type RunContext = {
  evalRunId: string;
  recordCall: (row: CallRecord & { evalRunId: string }) => void | Promise<void>;
};
export type CallContext = (ServiceContext | RunContext) & {
  related?: { type: string; id: string };
  expectedLessonProvider?: ModelTransport['provider'];
  onInterviewIssue?: (category: string) => void;
  onLessonAuditAttempt?: (event: LessonAuditAttempt) => void;
  onLessonAttempt?: (
    record: Pick<CallRecord, 'purpose' | 'status' | 'latencyMs' | 'errorCode'> &
      Partial<Pick<CallRecord, 'providerErrorType'>>,
  ) => void;
  onLessonIssue?: (
    category: 'malformed' | 'field' | 'evidence' | 'constraint',
    locations: LessonIssueLocation[],
  ) => void;
  beforeCall?: (purpose: LlmPurpose) => void | Promise<void>;
};

export function newAttempt(
  provider: ModelTransport['provider'],
  request: ModelRequest,
  promptRef: string,
  ctx: CallContext,
  invocationId = randomUUID(),
  attempt = 1,
): CallRecord {
  const calledAt = new Date();
  return {
    invocationId,
    attempt,
    provider,
    purpose: request.purpose,
    requestedModel: request.model,
    responseModel: null,
    systemFingerprint: null,
    params: request.params,
    promptRef,
    calledAt,
    latencyMs: 0,
    pricingPeriod: provider === 'deepseek' ? pricingPeriod(calledAt) : null,
    priceVersion: provider === 'deepseek' ? priceVersion : null,
    costUsd: null,
    ...unknownUsage,
    finishReason: null,
    status: 'succeeded',
    errorCode: null,
    providerStatus: null,
    providerErrorType: null,
    relatedType: ctx.related?.type ?? null,
    relatedId: ctx.related?.id ?? null,
  };
}

export function observeFrame(row: CallRecord, frame: ModelFrame) {
  row.responseModel = frame.responseModel ?? row.responseModel;
  row.systemFingerprint = frame.systemFingerprint ?? row.systemFingerprint;
  row.finishReason = frame.finishReason ?? row.finishReason;
  if (frame.usage) {
    const usage = frame.usage;
    row.cacheHitInputTokens = usage.cacheHitInputTokens ?? row.cacheHitInputTokens;
    row.cacheMissInputTokens = usage.cacheMissInputTokens ?? row.cacheMissInputTokens;
    row.outputTokens = usage.outputTokens ?? row.outputTokens;
    row.reasoningTokens = usage.reasoningTokens ?? row.reasoningTokens;
  }
}

export async function finishAttempt(ctx: CallContext, row: CallRecord, error?: ModelCallError) {
  row.latencyMs = Math.max(0, Date.now() - row.calledAt.getTime());
  row.costUsd =
    row.provider === 'fake' ? 0 : estimateCostUsd(row.requestedModel, row.pricingPeriod, row);
  if (error) {
    row.status = error.code === 'cancelled' ? 'cancelled' : 'failed';
    row.errorCode = error.code;
    row.providerStatus = error.httpStatus;
    row.providerErrorType = error.providerErrorType;
  }
  ctx.onLessonAttempt?.({
    purpose: row.purpose,
    status: row.status,
    latencyMs: row.latencyMs,
    errorCode: row.errorCode,
    providerErrorType: row.providerErrorType,
  });
  if ('ownerId' in ctx) await recordOwnerCall(ctx, row);
  else await ctx.recordCall({ ...row, evalRunId: ctx.evalRunId });
}

const httpError = z.object({ status: z.int().min(100).max(599) });
export function callError(error: unknown, signal?: AbortSignal) {
  if (signal?.aborted) return new ModelCallError('cancelled');
  if (error instanceof ModelCallError) return error;
  const http = httpError.safeParse(error);
  return new ModelCallError(
    'provider_error',
    http.success ? http.data.status : null,
    describeError(error),
  );
}

export function accountCallError(ctx: CallContext, error: ModelCallError) {
  if ('ownerId' in ctx) {
    if (error.httpStatus === 401 || error.httpStatus === 403)
      return new AppError('deepseek_key_rejected');
    if (error.httpStatus === 402) return new AppError('deepseek_balance');
  }
  return error;
}
