import { describe, expect, it } from 'vitest';
import {
  firstFindingOf,
  questionGroups,
  reviewActions,
  type ReportFinding,
  type ReportQuestion,
} from './review-detail';

function finding(id: string, overrides: Partial<ReportFinding> = {}): ReportFinding {
  return {
    id,
    verdict: 'keep',
    claim: '回答说明了排查顺序。',
    issueType: null,
    skill: '线上问题排查',
    criterion: null,
    evidence: [],
    sources: [],
    reason: null,
    action: null,
    ...overrides,
  };
}
function question(id: string, findings: ReportFinding[], followUp = 0): ReportQuestion {
  return {
    id,
    main: 1,
    followUp,
    focus: '缓存一致性',
    questionIds: [],
    answerIds: [],
    answered: true,
    findings,
  };
}
const learn = { type: 'learn' as const, instruction: '学习删除缓存失败后的补偿。' };
const reAnswer = { type: 're_answer' as const, instruction: '整理后重新回答。' };

describe('questionGroups', () => {
  it('counts kept findings per group, most pressing first, and skips withdrawn drafts', () => {
    const q = question('q1', [
      finding('a'),
      finding('b', { issueType: 'knowledge_gap', action: learn }),
      finding('c', { verdict: 'insufficient_evidence', claim: '' }),
      finding('d', { verdict: 'withdraw', issueType: 'knowledge_gap' }),
      finding('e', { verdict: 'revise', issueType: 'unclear_expression' }),
    ]);
    expect(questionGroups(q)).toEqual([
      { group: 'practice', count: 2 },
      { group: 'clarify', count: 1 },
      { group: 'demonstrated', count: 1 },
    ]);
  });
  it('returns nothing when a question kept no feedback', () => {
    expect(questionGroups(question('q1', [finding('d', { verdict: 'withdraw' })]))).toEqual([]);
  });
});

describe('firstFindingOf', () => {
  it('opens the first finding of a group in question order', () => {
    const questions = [
      question('q1', [finding('a')]),
      question('q2', [
        finding('b', { issueType: 'insufficient_context' }),
        finding('c', { issueType: 'knowledge_gap' }),
      ]),
      question('q3', [finding('d', { issueType: 'knowledge_gap' })]),
    ];
    expect(firstFindingOf(questions, 'practice')?.id).toBe('c');
    expect(firstFindingOf(questions, 'clarify')?.id).toBe('b');
    expect(firstFindingOf(questions, 'demonstrated')?.id).toBe('a');
  });
  it('never opens a withdrawn draft', () => {
    const questions = [question('q1', [finding('a', { verdict: 'withdraw' })])];
    expect(firstFindingOf(questions, 'demonstrated')).toBeUndefined();
  });
});

describe('reviewActions', () => {
  it('lists kept findings with an action in question order with their question', () => {
    const first = question('q1', [
      finding('a', { issueType: 'knowledge_gap', action: learn }),
      finding('b'),
    ]);
    const second = question(
      'q2',
      [
        finding('c', { verdict: 'withdraw', issueType: 'unclear_expression', action: reAnswer }),
        finding('d', { verdict: 'revise', issueType: 'unclear_expression', action: reAnswer }),
      ],
      1,
    );
    const actions = reviewActions([first, second]);
    expect(actions.map((a) => [a.question.id, a.finding.id, a.action.type])).toEqual([
      ['q1', 'a', 'learn'],
      ['q2', 'd', 're_answer'],
    ]);
  });
});
