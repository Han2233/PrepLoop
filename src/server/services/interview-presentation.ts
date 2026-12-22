import { readInterview, updateState } from '../db/repositories/interviews';
import type { ServiceContext } from './context';

const presentationGraceMs = 10_000;

export async function acknowledgeQuestionPresentation(
  ctx: ServiceContext,
  { projectId, interviewId, seq }: { projectId: string; interviewId: string; seq: number },
  now = Date.now,
) {
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, interviewId, true);
    const turn = row?.state.turns.at(-1);
    if (
      !row?.state.session?.minutes ||
      row.endedAt ||
      row.status !== 'awaiting_answer' ||
      turn?.seq !== seq ||
      !turn.publishedAt ||
      !turn.presentedAt
    )
      return null;

    const asOfMs = now();
    if (turn.acknowledgedAt) return { asOfMs, presentedAt: turn.presentedAt };
    const publishedMs = Date.parse(turn.publishedAt);
    if (!Number.isFinite(publishedMs)) return null;

    const presentedAt = new Date(
      Math.max(publishedMs, Math.min(asOfMs, publishedMs + presentationGraceMs)),
    ).toISOString();
    const acknowledgedAt = new Date(asOfMs).toISOString();
    const saved = await updateState(
      tx,
      row,
      {
        ...row.state,
        turns: [...row.state.turns.slice(0, -1), { ...turn, presentedAt, acknowledgedAt }],
      },
      null,
    );
    return saved ? { asOfMs, presentedAt } : null;
  });
}
