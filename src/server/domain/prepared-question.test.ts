import { describe, expect, it } from 'vitest';
import type { InterviewState, InterviewTurn } from './interview-state';
import { fitsExchange, nextIndependentTopic } from './prepared-question';

const draft = {
  question: '收到两份不同的排期表，怎么确认最终到场时间？',
  basis: null,
  questionTemplateId: null,
  targetCriterionIds: [],
};
const turn: InterviewTurn = {
  ...draft,
  question: '活动那天你主要负责什么？',
  answer: '我负责在门口引导。',
  call: null,
  seq: 1,
  parentSeq: null,
  mainIndex: 0,
  followUpIndex: 0,
  decision: { applied: 'next_question', proposal: null, override: 'follow_up_limit', call: null },
};
const next: InterviewState = {
  plan: [
    { focus: '分工', skillIds: [] },
    { focus: '排期核对', skillIds: [], angle: 'scenario' },
  ],
  status: 'asking',
  roleId: 'example',
  roleVersion: 'v1',
  questionsVersion: '1',
  rubricVersion: '1',
  mainIndex: 1,
  followUpIndex: 0,
  maxFollowUps: 0,
  session: { round: 'combined', minutes: 30 },
  turns: [turn],
};

describe('a prepared draft never selects the next topic', () => {
  it('requires an independent slot after the main question with time to spare', () => {
    const active = { ...next, mainIndex: 0, status: 'awaiting_answer' as const };
    expect(nextIndependentTopic(active)?.mainIndex).toBe(1);
    expect(nextIndependentTopic({ ...active, followUpIndex: 1 })).toBeUndefined();
    expect(
      nextIndependentTopic({
        ...active,
        plan: [active.plan[0]!, { ...active.plan[1]!, angle: 'ownership' }],
      }),
    ).toBeUndefined();
    expect(
      nextIndependentTopic({ ...active, session: { round: 'manager', minutes: 60 } }),
    ).toBeUndefined();
    expect(
      nextIndependentTopic({
        ...active,
        turns: [
          { ...turn, presentedAt: '2026-01-01T10:00:00Z', answeredAt: '2026-01-01T10:29:00Z' },
        ],
      }),
    ).toBeUndefined();
  });
  it('drops a speculative prompt on corrections, an answered topic or a cue in the actual reply', () => {
    expect(fitsExchange(next, draft)).toBe(true);
    for (const answer of [
      '不是我安排的。',
      '我已经确认最终到场时间并发到群里了。',
      '我接手的是排期核对。',
      '记不清了。',
    ]) {
      expect(fitsExchange({ ...next, turns: [{ ...turn, answer }] }, draft)).toBe(false);
    }
    expect(fitsExchange(next, { ...draft, question: turn.question })).toBe(false);
    expect(fitsExchange(next, { ...draft, basis: { source: 'resume', quote: '我负责接待' } })).toBe(
      false,
    );
    expect(
      fitsExchange(
        {
          ...next,
          turns: [
            {
              ...turn,
              decision: {
                ...turn.decision!,
                proposal: {
                  decision: 'next_question',
                  continuationQuote: '门口引导',
                  rationale: '可以接着问分工',
                  targetCriterionIds: [],
                },
              },
            },
          ],
        },
        draft,
      ),
    ).toBe(false);
  });
});
