import { AppError } from '../../errors';
import { and, eq } from 'drizzle-orm';
import type { ClipTarget } from '../../../lib/answer-clips';
import type { ServiceContext } from '../../services/context';
import { answerClips } from '../schema';
export type SavedClip = typeof answerClips.$inferSelect;
const scope = (ownerId: string, t: ClipTarget) =>
  and(
    eq(answerClips.ownerId, ownerId),
    eq(answerClips.projectId, t.projectId),
    eq(answerClips.interviewId, t.interviewId),
    eq(answerClips.seq, t.seq),
    eq(answerClips.id, t.clipId),
  );
export async function findClip(ctx: ServiceContext, t: ClipTarget) {
  const [row] = await ctx.db.select().from(answerClips).where(scope(ctx.ownerId, t));
  return row;
}
export async function insertClip(
  ctx: ServiceContext,
  t: ClipTarget,
  assetId: string,
  provider: string,
) {
  const [row] = await ctx.db
    .insert(answerClips)
    .values({
      id: t.clipId,
      ownerId: ctx.ownerId,
      projectId: t.projectId,
      interviewId: t.interviewId,
      seq: t.seq,
      assetId,
      provider,
      status: 'submitting',
    })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new AppError('not_found');
  return row;
}
export async function changeClip(
  ctx: ServiceContext,
  t: ClipTarget,
  expected: SavedClip['status'],
  patch: Pick<SavedClip, 'status'> &
    Partial<Pick<SavedClip, 'providerTaskId' | 'transcript' | 'rawResult'>>,
) {
  const [updated] = await ctx.db
    .update(answerClips)
    .set(patch)
    .where(and(scope(ctx.ownerId, t), eq(answerClips.status, expected)))
    .returning();
  const row = updated ?? (await findClip(ctx, t));
  if (!row) throw new Error('Missing answer clip.');
  return row;
}
