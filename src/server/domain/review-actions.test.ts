import { describe, expect, it } from 'vitest';
import {
  actionState,
  filledSkills,
  groupActions,
  rankActions,
  routeOrder,
  type ActionFinding,
} from './review-actions';

const findings: ActionFinding[] = [
  { findingId: 'f1', questionId: 'q1', skillId: 'cache', activity: 'learn' },
  { findingId: 'f2', questionId: 'q1', skillId: 'cache', activity: 're_answer' },
  { findingId: 'f3', questionId: 'q2', skillId: 'cache', activity: 'learn' },
  { findingId: 'f4', questionId: 'q2', skillId: 'tx', activity: 'learn' },
  { findingId: 'f5', questionId: 'q3', skillId: 'own', activity: 'supply_facts' },
  { findingId: 'f6', questionId: 'q3', skillId: 'own', activity: 'supply_facts' },
];
const route = [
  { title: '事务', skills: [{ skillId: 'tx', title: '事务边界' }] },
  { title: '缓存', skills: [{ skillId: 'cache', title: '删除失败的补偿' }] },
];

describe('groupActions', () => {
  it('merges study suggestions per skill and keeps other actions per finding', () => {
    expect(groupActions(findings)).toEqual([
      {
        key: 'learn:cache',
        activity: 'learn',
        skillId: 'cache',
        findingIds: ['f1', 'f3'],
        questionIds: ['q1', 'q2'],
      },
      {
        key: 're_answer:f2',
        activity: 're_answer',
        skillId: 'cache',
        findingIds: ['f2'],
        questionIds: ['q1'],
      },
      {
        key: 'learn:tx',
        activity: 'learn',
        skillId: 'tx',
        findingIds: ['f4'],
        questionIds: ['q2'],
      },
      {
        key: 'supply_facts:f5',
        activity: 'supply_facts',
        skillId: 'own',
        findingIds: ['f5'],
        questionIds: ['q3'],
      },
      {
        key: 'supply_facts:f6',
        activity: 'supply_facts',
        skillId: 'own',
        findingIds: ['f6'],
        questionIds: ['q3'],
      },
    ]);
  });
});

describe('filledSkills', () => {
  it('needs a kept positive finding and no kept issue for the same skill', () => {
    expect(
      filledSkills([
        { skillId: 'cache', verdict: 'keep', issueType: null },
        { skillId: 'tx', verdict: 'revise', issueType: null },
        { skillId: 'tx', verdict: 'keep', issueType: 'unclear_expression' },
        { skillId: 'own', verdict: 'withdraw', issueType: null },
        { skillId: 'mq', verdict: 'keep', issueType: 'insufficient_context' },
        { skillId: 'idem', verdict: 'insufficient_evidence', issueType: null },
        { skillId: 'idem', verdict: 'keep', issueType: null },
        { skillId: 'cache', verdict: 'withdraw', issueType: 'knowledge_gap' },
      ]),
    ).toEqual(new Set(['cache', 'idem']));
  });
});

describe('ranking', () => {
  const groups = groupActions(findings);
  it('orders by route position, then study first, then question order', () => {
    expect(routeOrder(groups, route).map((g) => g.key)).toEqual([
      'learn:tx',
      'learn:cache',
      're_answer:f2',
      'supply_facts:f5',
      'supply_facts:f6',
    ]);
    expect(routeOrder(groups, null).map((g) => g.key)).toEqual([
      'learn:cache',
      'learn:tx',
      're_answer:f2',
      'supply_facts:f5',
      'supply_facts:f6',
    ]);
  });
  it('follows the plan and its reasons, skipping unknown keys and appending unranked groups', () => {
    const ranked = rankActions(
      groups,
      [
        { key: 'learn:cache', reason: '缓存删除失败是本场唯一的知识缺口。' },
        { key: 'learn:gone', reason: '不存在。' },
        { key: 'supply_facts:f6', reason: '先补充本人负责的部分。' },
      ],
      route,
    );
    expect(ranked.map((g) => [g.key, g.reason])).toEqual([
      ['learn:cache', '缓存删除失败是本场唯一的知识缺口。'],
      ['supply_facts:f6', '先补充本人负责的部分。'],
      ['learn:tx', null],
      ['re_answer:f2', null],
      ['supply_facts:f5', null],
    ]);
  });
});

describe('actionState', () => {
  it('stays to do while any task is pending or missing', () => {
    const status = new Map([
      ['f1', 'resolved'],
      ['f3', 'pending'],
      ['f5', 'completed'],
      ['f6', 'resolved'],
    ]);
    expect(actionState({ findingIds: ['f1', 'f3'] }, status)).toBe('pending');
    expect(actionState({ findingIds: ['f1', 'f9'] }, status)).toBe('pending');
    expect(actionState({ findingIds: ['f1', 'f6'] }, status)).toBe('resolved');
    expect(actionState({ findingIds: ['f1', 'f5'] }, status)).toBe('completed');
  });
});
