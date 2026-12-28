import { randomUUID } from 'node:crypto';
import { resolveClosingQuestion } from '../agents/interviewer/closing';
import type { generateStructured } from '../ai';
import {
  MAX_CLOSING_QUESTIONS,
  type ClosingExchange,
  type ClosingTurn,
} from '../../lib/interview-closing';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import { canAskNextMain, remainingTime } from '../domain/interview-state';
import { readInterview, updateState, type SavedInterview } from '../db/repositories/interviews';
import { readDocument } from '../db/repositories/project-documents';
import type { ServiceContext } from './context';

export const closingInput = interviewIds.extend({
  question: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((text) => !text.includes('\0'))
    .nullable(),
});

export function closingEligible(row: Pick<SavedInterview, 'source' | 'endedAt' | 'state'>) {
  const { state } = row;
  return (
    row.source === 'mock' &&
    Boolean(row.endedAt) &&
    state.status === 'completed' &&
    !!state.session &&
    !state.guidedPractice &&
    !state.retake &&
    remainingTime(state) > 0 &&
    !canAskNextMain(state) &&
    state.turns.some(
      (turn) => turn.mainIndex === state.mainIndex && !turn.followUpIndex && turn.answer != null,
    )
  );
}

function existingClosingTurns(closing: ClosingExchange | undefined): ClosingTurn[] {
  if (!closing || closing.kind !== 'answered') return [];
  if (closing.turns?.length) return closing.turns;
  return [
    {
      question: closing.question,
      reply: closing.reply,
      ...(closing.jdQuote && { jdQuote: closing.jdQuote }),
      ...(closing.simulated !== undefined && { simulated: closing.simulated }),
      ...(closing.coaching && { coaching: closing.coaching }),
    },
  ];
}

function closingExcerpts(jd: string) {
  return jd
    .split(/[\r\n。！？；]+/u)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/u, '').trim())
    .filter((line) => line.length >= 6 && line.length <= 280)
    .slice(0, 160);
}

export function closingReply(question: string, jd: string): ClosingExchange & { kind: 'answered' } {
  const clauses = closingExcerpts(jd);
  const namedPhrases = [...question.matchAll(/[「“]([^」”]{6,100})[」”]/gu)]
    .map((match) => match[1]!)
    .filter((phrase) => !/[\r\n]/u.test(phrase));
  // The excerpt is supporting context. A shared phrase alone cannot answer the question.
  const literalSpans = new Set(question.match(/[\p{L}\p{N}][\p{L}\p{N} ]{7,}/gu) ?? []);
  const sharesWording = (clause: string) =>
    [...literalSpans].some((span) => {
      for (let offset = 0; offset + 8 <= span.length; offset++)
        if (clause.includes(span.slice(offset, offset + 8))) return true;
      return false;
    });
  const jdQuote = clauses.find(
    (clause) =>
      question.includes(clause) ||
      namedPhrases.some((phrase) => clause.includes(phrase)) ||
      sharesWording(clause),
  );
  const simulated = !jdQuote;
  const reply = jdQuote
    ? '这部分有写进岗位描述，团队会围绕这项核心职责推进落地；具体分工与节奏可在正式面试中向团队确认。'
    : '【模拟团队回复】手头的岗位描述里没有展开这部分细节，通常团队会按当季核心目标与里程碑安排协作，建议正式面试时直接与用人主管核实。';
  const coaching = jdQuote
    ? '资深信号点评：紧扣岗位描述反问落地分工能体现认真准备，若进一步追问该职责的核心衡量标准会更具资深视角。'
    : '资深信号点评：主动了解团队运作方式是不错的信号，若将问题聚焦到入职前 90 天最关键的业务挑战与衡量指标会更具资深感。';
  const turn: ClosingTurn = {
    question,
    reply,
    ...(jdQuote && { jdQuote }),
    simulated,
    coaching,
  };
  return {
    kind: 'answered',
    ...turn,
    turns: [turn],
  };
}

export async function interviewClosingView(ctx: ServiceContext, projectId: string, id: string) {
  const row = await readInterview(ctx, projectId, id);
  if (!row || !closingEligible(row)) return null;
  const exchange = row.state.closing ?? null;
  const turns = existingClosingTurns(exchange ?? undefined);
  return {
    exchange,
    remainingQuestions:
      exchange?.kind === 'skipped' ? 0 : Math.max(0, MAX_CLOSING_QUESTIONS - turns.length),
  };
}

export async function saveInterviewClosing(
  ctx: ServiceContext,
  input: z.infer<typeof closingInput>,
  generate?: typeof generateStructured,
) {
  const { interviewId, projectId, question } = closingInput.parse(input);
  const leaseId = randomUUID();
  const claim = await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, interviewId, true);
    if (!row || !closingEligible(row)) return { status: 'missing' } as const;
    const { state } = row;
    if (state.closing?.kind === 'skipped') return { status: 'saved' } as const;
    const priorTurns = existingClosingTurns(state.closing);
    if (question === null) {
      if (priorTurns.length > 0) return { status: 'saved' } as const;
      const { closingLease: _lease, ...savedState } = state;
      await updateState(tx, row, { ...savedState, closing: { kind: 'skipped' } }, row.endedAt);
      return { status: 'saved' } as const;
    }
    if (priorTurns.length >= MAX_CLOSING_QUESTIONS) return { status: 'saved' } as const;
    if (state.closingLease && state.closingLease.expiresAt > Date.now())
      return { status: 'busy' } as const;
    const closingLease = { id: leaseId, expiresAt: Date.now() + 20_000 };
    await updateState(tx, row, { ...state, closingLease }, row.endedAt);
    return {
      status: 'claimed',
      jdId: row.jdId,
      question,
      priorTurnCount: priorTurns.length,
    } as const;
  });
  if (claim.status !== 'claimed') {
    if (claim.status === 'busy') return 'busy' as const;
    return claim.status === 'saved';
  }

  const jd = claim.jdId ? await readDocument(ctx, projectId, 'job_description', claim.jdId) : null;
  const excerpts = closingExcerpts(jd?.text ?? '');
  const fallback = closingReply(claim.question, jd?.text ?? '');
  const offlineIndex = fallback.jdQuote ? excerpts.indexOf(fallback.jdQuote) : -1;
  const result = await resolveClosingQuestion(
    claim.question,
    excerpts,
    offlineIndex >= 0 ? offlineIndex : null,
    { ...ctx, related: { type: 'interview', id: interviewId } },
    AbortSignal.timeout(12_000),
    generate,
  ).catch(() => null);

  let nextTurn: ClosingTurn = {
    question: fallback.question,
    reply: fallback.reply,
    ...(fallback.jdQuote && { jdQuote: fallback.jdQuote }),
    simulated: fallback.simulated,
    coaching: fallback.coaching,
  };
  if (result) {
    const { quoteIndex, reply, simulated, coaching, suggestion } = result.output;
    const jdQuote = quoteIndex === null ? undefined : excerpts[quoteIndex];
    const isSimulated = jdQuote ? false : simulated;
    const normalizedReply =
      isSimulated && !reply.startsWith('【模拟团队回复】') ? '【模拟团队回复】' + reply : reply;
    nextTurn = {
      question: claim.question,
      ...(jdQuote && { jdQuote }),
      simulated: isSimulated,
      coaching,
      reply: suggestion
        ? normalizedReply + '（可继续追问：「' + suggestion + '」）'
        : normalizedReply,
    };
  }
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, interviewId, true);
    if (!row || !closingEligible(row)) return false;
    if (row.state.closing?.kind === 'skipped') return true;
    const priorTurns = existingClosingTurns(row.state.closing);
    if (priorTurns.length >= MAX_CLOSING_QUESTIONS) return true;
    if (row.state.closingLease?.id !== leaseId) return 'busy' as const;
    const turns = [...priorTurns, nextTurn];
    const closing: ClosingExchange = {
      kind: 'answered',
      ...nextTurn,
      turns,
    };
    const { closingLease: _lease, ...state } = row.state;
    return Boolean(await updateState(tx, row, { ...state, closing }, row.endedAt));
  });
}
