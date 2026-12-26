import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { jobs } from '../db/schema';
import type { ReviewDispatch, ReviewSample } from '../domain/review-schedule';
import type { ReviewStages } from '../pipelines/review/checkpoint';
import type { ServiceContext } from './context';
import { reviewJobType } from './reviews';

const ms = z.int().nonnegative();
const itemTime = z.strictObject({
  seq: z.int().positive(),
  size: ms,
  material: z.boolean(),
  waitMs: ms,
  boundaryMs: ms,
  draftMs: ms,
  discoveryMs: ms.default(0),
  advanceMs: ms.optional(),
  advanced: z.boolean().optional(),
  advancePartial: z.boolean().optional(),
  verificationMs: ms,
  citationsMs: ms,
  writeMs: ms,
  elapsedMs: ms,
  resumed: z.array(z.enum(['boundary', 'draft', 'discovery', 'verification', 'citations'])),
});
export type ReviewItemTime = z.infer<typeof itemTime>;

const profile = z.object({
  model: z.string(),
  provider: z.string(),
  items: z.array(itemTime),
});

type Mode = Pick<z.infer<typeof profile>, 'model' | 'provider'>;

export function reviewSamples(value: unknown, mode: Mode): ReviewSample[] {
  const data = profile.safeParse(value).data;
  if (data?.provider !== mode.provider || data.model !== mode.model) return [];
  return data.items.flatMap((item) => {
    if (item.resumed.length || !item.size || !item.elapsedMs) return [];
    const durationMs =
      item.boundaryMs +
      Math.max(item.draftMs, item.discoveryMs) +
      item.verificationMs +
      item.citationsMs;
    return durationMs > 0 ? [{ material: item.material, size: item.size, durationMs }] : [];
  });
}

// Read only bounded owner-specific aggregate timings, never archived questions or answers.
export async function reviewDispatch(
  ctx: ServiceContext,
  dispatch: ReviewDispatch,
  mode: Mode,
  count: number,
): Promise<ReviewDispatch> {
  if (dispatch.schedule !== 'history' || dispatch.history || count < 4) return dispatch;
  const rows = await ctx.db
    .select({ timing: sql<unknown>`${jobs.state}->'reviewTiming'` })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, reviewJobType),
        eq(jobs.status, 'succeeded'),
      ),
    )
    .orderBy(desc(jobs.updatedAt))
    .limit(12);
  return { ...dispatch, history: rows.flatMap(({ timing }) => reviewSamples(timing, mode)) };
}

export const nowMs = () => Math.round(performance.now());

export function trackItem(seq: number, size: number, material: boolean, queueStart: number) {
  const start = nowMs();
  const item: ReviewItemTime = {
    seq,
    size,
    material,
    waitMs: start - queueStart,
    boundaryMs: 0,
    draftMs: 0,
    discoveryMs: 0,
    verificationMs: 0,
    citationsMs: 0,
    writeMs: 0,
    elapsedMs: 0,
    resumed: [],
  };
  return {
    item,
    stage(key: keyof ReviewStages, cached: boolean) {
      if (cached) {
        item.resumed.push(key);
        return;
      }
      const before = nowMs();
      return () => {
        item[`${key}Ms`] += nowMs() - before;
      };
    },
    async write(save: () => Promise<void>) {
      const before = nowMs();
      try {
        await save();
      } finally {
        item.writeMs += nowMs() - before;
      }
    },
    end() {
      item.elapsedMs = nowMs() - start;
    },
  };
}
