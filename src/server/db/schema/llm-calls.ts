import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { GenerationParams, LlmPurpose } from '../../ai/config';
import type { CallRecord } from '../../ai/types';
import { idColumn } from './columns';
import { users } from './users';

export const llmCalls = pgTable(
  'llm_calls',
  {
    id: idColumn(),
    ownerId: uuid().references(() => users.id),
    evalRunId: text(),
    invocationId: uuid().notNull(),
    attempt: integer().notNull(),
    provider: text().$type<CallRecord['provider']>().notNull(),
    purpose: text().$type<LlmPurpose>().notNull(),
    requestedModel: text().notNull(),
    responseModel: text(),
    systemFingerprint: text(),
    params: jsonb().$type<GenerationParams>().notNull(),
    promptRef: text().notNull(),
    cacheHitInputTokens: integer(),
    cacheMissInputTokens: integer(),
    outputTokens: integer(),
    reasoningTokens: integer(),
    costUsd: numeric({ precision: 18, scale: 9, mode: 'number' }),
    pricingPeriod: text().$type<CallRecord['pricingPeriod']>(),
    priceVersion: text(),
    latencyMs: integer().notNull(),
    calledAt: timestamp({ withTimezone: true }).notNull(),
    finishReason: text(),
    status: text({ enum: ['succeeded', 'failed', 'cancelled'] }).notNull(),
    errorCode: text().$type<CallRecord['errorCode']>(),
    providerStatus: integer(),
    providerErrorType: text(),
    relatedType: text(),
    relatedId: text(),
  },
  (table) => [
    check('llm_calls_one_scope', sql`num_nonnulls(${table.ownerId}, ${table.evalRunId}) = 1`),
    check('llm_calls_positive_attempt', sql`${table.attempt} > 0`),
    unique('llm_calls_invocation_attempt').on(table.invocationId, table.attempt),
    index('llm_calls_owner_time_idx').on(table.ownerId, table.calledAt),
    index('llm_calls_run_time_idx').on(table.evalRunId, table.calledAt),
  ],
);
