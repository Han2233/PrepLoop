import { randomUUID } from 'node:crypto';
import { resolveClosingQuestion } from '../agents/interviewer/closing';
import type { generateStructured } from '../ai';
import type { ClosingExchange } from '../../lib/interview-closing';
import { z } from 'zod';
import { interviewIds } from '../../lib/interviews';
import { remainingTime } from '../domain/interview-state';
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
  const minutes = state.session?.minutes;
  return (
    row.source === 'mock' &&
    Boolean(row.endedAt) &&
    state.status === 'completed' &&
    !!state.session &&
    (minutes === undefined || minutes >= 30) &&
    !state.guidedPractice &&
    !state.retake &&
    remainingTime(state) > 0 &&
    state.mainIndex + 1 === state.plan.length &&
    state.turns.some(
      (turn) => turn.mainIndex === state.mainIndex && !turn.followUpIndex && turn.answer != null,
    )
  );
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
  return {
    kind: 'answered',
    question,
    ...(jdQuote && { jdQuote }),
    reply: jdQuote
      ? '这部分有写进岗位描述。具体怎么安排，还需要和团队确认。'
      : '手头的岗位描述里没写这部分，我还回答不了这个问题。',
  };
}

export async function interviewClosingView(ctx: ServiceContext, projectId: string, id: string) {
  const row = await readInterview(ctx, projectId, id);
  if (!row || !closingEligible(row)) return null;
  return { exchange: row.state.closing ?? null };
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
    if (state.closing) return { status: 'saved' } as const;
    if (question === null) {
      const { closingLease: _lease, ...savedState } = state;
      await updateState(tx, row, { ...savedState, closing: { kind: 'skipped' } }, row.endedAt);
      return { status: 'saved' } as const;
    }
    if (state.closingLease && state.closingLease.expiresAt > Date.now())
      return { status: 'busy' } as const;
    const closingLease = { id: leaseId, expiresAt: Date.now() + 20_000 };
    await updateState(tx, row, { ...state, closingLease }, row.endedAt);
    return { status: 'claimed', jdId: row.jdId, question } as const;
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

  let closing: ClosingExchange = fallback;
  if (result) {
    const { quoteIndex, suggestion } = result.output;
    const jdQuote = quoteIndex === null ? undefined : excerpts[quoteIndex];
    closing = {
      kind: 'answered',
      question: claim.question,
      ...(jdQuote && { jdQuote }),
      reply: jdQuote
        ? suggestion
          ? '如果还想了解细节，可以接着问「' + suggestion + '」'
          : '这是目前能确认的安排。'
        : '这点我手头的资料里没写，还得和团队确认。' +
          (suggestion ? '你可以接着问「' + suggestion + '」' : ''),
    };
  }
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const row = await readInterview(tx, projectId, interviewId, true);
    if (!row || !closingEligible(row)) return false;
    if (row.state.closing) return true;
    if (row.state.closingLease?.id !== leaseId) return 'busy' as const;
    const { closingLease: _lease, ...state } = row.state;
    return Boolean(await updateState(tx, row, { ...state, closing }, row.endedAt));
  });
}
