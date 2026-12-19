import { describe, expect, it } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { advanceInterview as advance, createInterviewState } from './interview-state';

const role = await loadRoleConfig('backend');
const topic = { focus: '接口的响应约定', skillIds: [] };
const initial = createInterviewState(role, [topic, { ...topic, focus: '监控与排查' }]);
const call = { invocationId: 'unit-call', attempt: 1, promptRef: 'unit' };
const draft = {
  question: '你会如何设计接口？',
  questionTemplateId: null,
  basis: null,
  targetCriterionIds: [],
};
const start = { type: 'start' } as const;
const main = { type: 'present_main', draft, call } as const;
const answer = { type: 'answer', text: '我会记录请求耗时。' } as const;
const follow = {
  type: 'decision' as const,
  proposal: {
    decision: 'follow_up' as const,
    question: '怎么选择观察窗口？',
    answerQuote: '请求耗时',
    rationale: '澄清观察窗口。',
    targetCriterionIds: [],
  },
  call,
};
const next = {
  type: 'decision' as const,
  proposal: {
    decision: 'next_question' as const,
    rationale: '方向已覆盖。',
    targetCriterionIds: [],
  },
  call,
};
const present = { type: 'present_follow_up' } as const;
const asking = advance(initial, start);
const waiting = advance(asking, main);
const deciding = advance(waiting, answer);
const followPending = advance(deciding, follow);
const afterOne = advance(advance(followPending, present), answer);
const afterTwo = advance(advance(advance(afterOne, follow), present), answer);
const nextMain = advance(afterTwo, follow);
const complete = advance(advance(advance(nextMain, main), answer), next);
const abandoned = advance(waiting, { type: 'abandon' });

describe('interview transitions', () => {
  it('assigns every follow-up to its main turn and overrides a third request', () => {
    expect(nextMain).toMatchObject({ status: 'asking', mainIndex: 1, followUpIndex: 0 });
    expect(nextMain.turns.map((t) => [t.seq, t.parentSeq, t.followUpIndex])).toEqual([
      [1, null, 0],
      [2, 1, 1],
      [3, 1, 2],
    ]);
    expect(nextMain.turns.at(-1)?.decision).toMatchObject({
      applied: 'next_question',
      override: 'follow_up_limit',
      proposal: { decision: 'follow_up' },
    });
    expect(complete.turns.at(-1)).toMatchObject({
      seq: 4,
      parentSeq: null,
      mainIndex: 1,
      followUpIndex: 0,
      answer: answer.text,
    });
    expect(complete.status).toBe('completed');
    expect(waiting.turns[0]?.answer).toBeNull();
    expect(deciding.turns[0]?.decision).toBeNull();
  });
  it('allows early next, follows up on the last topic, then ends when its budget is exhausted', () => {
    const second = advance(deciding, next);
    const final = advance(advance(second, main), answer);
    const first = advance(advance(advance(final, follow), present), answer);
    const secondFollow = advance(advance(advance(first, follow), present), answer);
    expect(advance(secondFollow, follow)).toMatchObject({
      status: 'completed',
      turns: expect.arrayContaining([
        expect.objectContaining({
          decision: expect.objectContaining({ applied: 'completed', override: 'follow_up_limit' }),
        }),
      ]),
    });
  });
  it('honours stricter role limits, ends empty plans, and accepts topics without a template', () => {
    expect(advance(createInterviewState(role, []), start).status).toBe('completed');
    expect(() =>
      createInterviewState(role, [{ ...topic, skillIds: ['other.role.skill'] }]),
    ).toThrow();
    expect(() => createInterviewState(role, [{ ...topic, focus: ' ' }])).toThrow();
    for (const [configured, effective] of [
      [0, 0],
      [1, 1],
      [5, 2],
    ] as const) {
      const state = createInterviewState(
        { ...role, followUpPolicy: { ...role.followUpPolicy, maxFollowUps: configured } },
        [topic],
      );
      expect(state.maxFollowUps).toBe(effective);
      const result = advance(advance(advance(advance(state, start), main), answer), follow);
      expect(result.status).toBe(effective === 0 ? 'completed' : 'asking');
    }
  });
  it.each([
    ['initial', initial, ['start']],
    ['asking', asking, ['present_main']],
    ['waiting', waiting, ['answer']],
    ['deciding', deciding, ['decision']],
    ['at the follow-up limit', afterTwo, ['apply_limit', 'decision']],
    ['asking follow-up', followPending, ['present_follow_up']],
    ['completed', complete, []],
    ['abandoned', abandoned, []],
  ] as const)('rejects out-of-order events in %s', (_label, state, allowed) => {
    for (const event of [start, main, present, answer, next, { type: 'apply_limit' } as const]) {
      if (!(allowed as readonly string[]).includes(event.type))
        expect(() => advance(state, event)).toThrow(/transition/);
    }
    const stopped = advance(state, { type: 'abandon' });
    expect(stopped.status).toBe(state.status === 'completed' ? 'completed' : 'abandoned');
    expect(stopped.turns).toEqual(state.turns);
  });
  it('rejects empty submissions without consuming the question and keeps the original answer', () => {
    for (const text of ['  ', '\0'])
      expect(() => advance(waiting, { type: 'answer', text })).toThrow();
    expect(advance(waiting, { type: 'answer', text: '  原话 ' }).turns[0]?.answer).toBe('  原话 ');
  });
});

it('applies the chosen follow-up cap separately to each main question', () => {
  const state = createInterviewState(role, [topic, topic], 5);
  let deciding = advance(advance(advance(state, start), main), answer);
  for (let i = 0; i < 2; i++) {
    for (let depth = 1; depth <= 5; depth++) {
      const waiting = advance(advance(deciding, follow), present);
      expect(waiting.turns.at(-1)).toMatchObject({
        mainIndex: i,
        followUpIndex: depth,
        parentSeq: i * 6 + 1,
      });
      deciding = advance(waiting, answer);
    }
    const next = advance(deciding, follow);
    expect(next.turns.at(-1)?.decision?.override).toBe('follow_up_limit');
    if (i === 0) deciding = advance(advance(next, main), answer);
    else expect(next.status).toBe('completed');
  }
});

it('moves past a skipped question without manufacturing an answer or follow-up', () => {
  const skipped = advance(waiting, { type: 'skip' });
  expect(skipped).toMatchObject({ status: 'asking', mainIndex: 1, followUpIndex: 0 });
  expect(skipped.turns[0]).toMatchObject({ answer: null, skipped: true });
  expect(advance(advance(skipped, main), { type: 'skip' }).status).toBe('completed');
});
