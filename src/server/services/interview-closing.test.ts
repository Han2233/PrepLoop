import { describe, expect, it } from 'vitest';
import { closingEligible, closingReply } from './interview-closing';
import type { InterviewState } from '../domain/interview-state';

describe('candidate closing exchange', () => {
  const topic = { focus: '组织活动', skillIds: [] };
  const completed: InterviewState = {
    status: 'completed',
    roleId: 'test',
    roleVersion: 'test',
    questionsVersion: 'test',
    rubricVersion: 'test',
    plan: [topic],
    session: { round: 'manager', minutes: 30 },
    mainIndex: 0,
    followUpIndex: 0,
    maxFollowUps: 0,
    turns: [
      {
        seq: 1,
        parentSeq: null,
        mainIndex: 0,
        followUpIndex: 0,
        call: null,
        question: '你当时负责哪一部分？',
        basis: null,
        questionTemplateId: null,
        targetCriterionIds: [],
        answer: '我负责记录报名信息。',
        decision: null,
      },
    ],
  };
  const eligible = (state: InterviewState) =>
    closingEligible({ source: 'mock', state, endedAt: new Date() });

  it('unlocks closing Q&A for all completed mock sessions regardless of duration', () => {
    expect(eligible(completed)).toBe(true);
    expect(eligible({ ...completed, session: { round: 'manager', minutes: 15 } })).toBe(true);
    expect(eligible({ ...completed, session: { round: 'combined', minutes: 5 } })).toBe(true);
    expect(eligible({ ...completed, session: { round: 'project_deep_dive', minutes: 15 } })).toBe(
      true,
    );
    expect(eligible({ ...completed, status: 'abandoned' })).toBe(false);
    expect(eligible({ ...completed, plan: [topic, topic] })).toBe(false);
    expect(
      eligible({
        ...completed,
        turns: [{ ...completed.turns[0]!, answer: null, skipped: true }],
      }),
    ).toBe(false);
    expect(
      eligible({
        ...completed,
        turns: [
          {
            ...completed.turns[0]!,
            presentedAt: '2026-01-01T12:00:00.000Z',
            answeredAt: '2026-01-01T12:30:01.000Z',
          },
        ],
      }),
    ).toBe(false);
  });

  it('allows closing after the scheduled topics when remaining time cannot cover a reserve topic', () => {
    expect(
      eligible({
        ...completed,
        plan: [topic, topic],
        plannedMainCount: 1,
        session: { round: 'professional', minutes: 30 },
        turns: [
          {
            ...completed.turns[0]!,
            presentedAt: '2026-01-01T12:00:00.000Z',
            answeredAt: '2026-01-01T12:28:00.000Z',
          },
        ],
      }),
    ).toBe(true);
  });

  it('allows a closing question after skipping the final optional probe', () => {
    const main = completed.turns[0]!;
    expect(
      eligible({
        ...completed,
        maxFollowUps: 1,
        followUpIndex: 1,
        turns: [
          main,
          { ...main, seq: 2, followUpIndex: 1, parentSeq: 1, skipped: true, answer: null },
        ],
      }),
    ).toBe(true);
  });

  it('quotes the saved description verbatim or labels a simulated team reply with seniority coaching', () => {
    const line = '负责安排季度志愿者培训';
    expect(closingReply('「季度志愿者培训」怎么分工？', line + '。')).toMatchObject({
      kind: 'answered',
      jdQuote: line,
      simulated: false,
      coaching: expect.stringContaining('资深信号点评'),
    });
    const fallback = closingReply('新人培训通常要多久？', line + '。');
    expect(fallback).toMatchObject({
      kind: 'answered',
      simulated: true,
      reply: expect.stringContaining('【模拟团队回复】'),
      coaching: expect.stringContaining('资深信号点评'),
    });
    expect(fallback).not.toHaveProperty('jdQuote');
  });
});
