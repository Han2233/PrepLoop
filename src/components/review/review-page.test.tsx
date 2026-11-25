import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReportFinding, ReportQuestion } from '@/lib/review-detail';
import { FindingCard } from './finding-card';
import { QuestionNav, questionStatusText } from './question-nav';
import { ReportOverview } from './report-overview';

const utterance = '00000000-0000-4000-8000-000000000001';
function finding(id: string, overrides: Partial<ReportFinding> = {}): ReportFinding {
  return {
    id,
    verdict: 'keep',
    claim: '回答给出了排查顺序。',
    issueType: null,
    skill: '线上问题排查',
    criterion: '讲清排查顺序与证据',
    evidence: [],
    sources: [],
    reason: '原话包含排查步骤。',
    action: null,
    ...overrides,
  };
}
function question(
  id: string,
  main: number,
  followUp: number,
  findings: ReportFinding[],
  answered = true,
): ReportQuestion {
  return {
    id,
    main,
    followUp,
    focus: main === 1 ? '缓存一致性' : '消息幂等',
    questionIds: [],
    answerIds: [],
    answered,
    findings,
  };
}
const learn = { type: 'learn' as const, instruction: '学习删除缓存失败后的补偿。' };
const reAnswer = { type: 're_answer' as const, instruction: '整理后重新回答。' };
const questions = [
  question('q1', 1, 0, [
    finding('f1'),
    finding('f2', { issueType: 'knowledge_gap', skill: '缓存一致性', action: learn }),
  ]),
  question('q2', 1, 1, [
    finding('f3', { verdict: 'withdraw', issueType: 'unclear_expression', action: reAnswer }),
    finding('f4', { verdict: 'revise', issueType: 'unclear_expression', action: reAnswer }),
  ]),
  question('q3', 1, 2, [finding('f5', { verdict: 'withdraw' })]),
  question('q4', 2, 0, [], false),
];

describe('ReportOverview', () => {
  it('counts kept feedback into tiles that open their first finding', () => {
    const html = render(<ReportOverview questions={questions} onSelect={() => {}} />);
    expect(html.match(/data-variant="raised"/g)).toHaveLength(1);
    expect(html).toContain('已回答 3 道');
    expect(html).toContain('2 道主问题 · 2 次追问');
    expect(html).toContain('aria-label="已展现 1 条，定位到第一条"');
    expect(html).toContain('aria-label="待练习 2 条，定位到第一条"');
    expect(html).toMatch(/disabled="" aria-label="待澄清 0 条"/);
  });
  it('lists each kept follow-up action with its question and skill, without withdrawn drafts', () => {
    const html = render(<ReportOverview questions={questions} onSelect={() => {}} />);
    expect(html).toContain('本场后续行动');
    expect(html).toContain('开始短课');
    expect(html).toContain('主问题 1 · 缓存一致性');
    expect(html).toContain('主问题 1 · 追问 1 · 线上问题排查');
    expect(html.match(/重新回答/g)).toHaveLength(1);
    expect(html).not.toContain('显示其余');
  });
  it('folds a long action list and says when there is nothing to follow up', () => {
    const many = [
      question(
        'q1',
        1,
        0,
        Array.from({ length: 7 }, (_, i) =>
          finding('m' + i, { issueType: 'knowledge_gap', action: learn }),
        ),
      ),
    ];
    expect(render(<ReportOverview questions={many} onSelect={() => {}} />)).toContain(
      '显示其余 2 项',
    );
    const none = [question('q1', 1, 0, [finding('a')])];
    expect(render(<ReportOverview questions={none} onSelect={() => {}} />)).toContain(
      '本场没有需要跟进的行动。',
    );
  });
});

describe('QuestionNav', () => {
  it('groups follow-ups under their main question and marks each question’s feedback', () => {
    const html = render(<QuestionNav questions={questions} current="q2" onSelect={() => {}} />);
    expect(html).toContain('主问题 1 · 缓存一致性');
    expect(html).toContain('主问题 2 · 消息幂等');
    expect(html).toContain('aria-pressed="false" aria-label="主问题 1，待练习 1、已展现 1"');
    expect(html).toContain('aria-pressed="true" aria-label="主问题 1 · 追问 1，待练习 1"');
    expect(html).toContain('aria-label="主问题 1 · 追问 2，无保留反馈"');
    expect(html).toContain('aria-label="主问题 2，未作答"');
  });
  it('describes questions without feedback instead of leaving them blank', () => {
    expect(questionStatusText(questions[2]!)).toBe('无保留反馈');
    expect(questionStatusText(questions[3]!)).toBe('未作答');
  });
});

describe('FindingCard', () => {
  const quoted = finding('f2', {
    issueType: 'knowledge_gap',
    skill: '缓存一致性',
    action: learn,
    evidence: [
      {
        revisionId: utterance,
        utteranceId: utterance,
        charStart: 0,
        charEnd: 6,
        quote: '先删缓存再写库',
      },
    ],
    sources: [{ id: 's1', title: '缓存更新策略', url: 'https://example.com', text: '先写库。' }],
  });
  it('shows the quote with its time, the advice and the action in the card', () => {
    const html = render(
      <FindingCard
        entry={quoted}
        selected={false}
        index={0}
        audioLabels={['01:14–01:32']}
        actionEntry={<button type="button">开始短课</button>}
        onLocate={() => {}}
      />,
    );
    expect(html).toContain('知识缺口');
    expect(html).toContain('缓存一致性');
    expect(html).toContain('01:14–01:32');
    expect(html).toContain('先删缓存再写库');
    expect(html).toContain('定位回答原话');
    expect(html).toContain('练习建议 · 针对性学习');
    expect(html).toContain('开始短课');
    // The grounds stay folded until asked for.
    expect(html).toMatch(/aria-expanded="false"[^>]*>.*评价依据/);
    expect(html).toMatch(/hidden=""[^>]*>.*岗位评价要点/);
  });
  it('marks the located quote on the selected card', () => {
    const html = render(<FindingCard entry={quoted} selected index={0} onLocate={() => {}} />);
    expect(html).toContain('ring-selection-ring');
    expect(html).toContain('原话已定位');
    expect(html).toContain('aria-pressed="true"');
  });
  it('keeps inconclusive feedback neutral and without a claim', () => {
    const html = render(
      <FindingCard
        entry={finding('f9', {
          verdict: 'insufficient_evidence',
          claim: '',
          skill: null,
          criterion: null,
          reason: '音频不清，无法判断。',
        })}
        selected={false}
        index={0}
        onLocate={() => {}}
      />,
    );
    expect(html).toContain('信息不足 · 不作负面判断');
    expect(html).toContain('需要补充或澄清');
    expect(html).toContain('bg-muted');
    expect(html).not.toContain('评价依据');
  });
});
