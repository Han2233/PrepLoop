import { and, count, eq, gte, lt, sql } from 'drizzle-orm';
import type { CallRecord } from '../../ai/types';
import type { ServiceContext } from '../../services/context';
import { llmCalls } from '../schema';

export async function recordOwnerCall(ctx: ServiceContext, record: CallRecord) {
  await ctx.db.insert(llmCalls).values({ ...record, ownerId: ctx.ownerId, evalRunId: null });
}

/** Half-open UTC interval. Unknown or interrupted usage is reported separately. */
export async function ownerCallTotals(ctx: ServiceContext, from: Date, until: Date) {
  const [totals] = await ctx.db
    .select({
      calls: count(),
      knownCostUsd: sql`coalesce(sum(${llmCalls.costUsd}), 0)`.mapWith(Number),
      unknownCostCalls: sql`count(*) filter (where ${llmCalls.costUsd} is null)`.mapWith(Number),
    })
    .from(llmCalls)
    .where(
      and(
        eq(llmCalls.ownerId, ctx.ownerId),
        gte(llmCalls.calledAt, from),
        lt(llmCalls.calledAt, until),
      ),
    );
  return totals!;
}
