import { renderToStaticMarkup as render } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { describe, expect, it, vi } from 'vitest';
import type { ReportFinding, ReportQuestion, ReviewActionItem } from '@/lib/review-detail';
import { alignAnswers, type comparisonSide } from '@/lib/answer-comparison';
import { AnswerComparison } from './answer-comparison';
import { FindingCard } from './finding-card';
import { QuestionNav, questionStatusText } from './question-nav';
import { ReportOverview } from './report-overview';
import { replaceReportHash, ReportReader } from './report-reader';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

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
  it('keeps the answer count but removes empty tiles and actions when there is no kept feedback', () => {
    const html = render(
      <ReportOverview questions={[question('one', 1, 0, [])]} onSelect={() => {}} />,
    );
    expect(html).toContain('已回答 1 道');
    expect(html).not.toContain('待补强 0 条');
    expect(html).not.toContain('本场后续行动');
    expect(html).toContain('本场没有保留的反馈');
  });
  it('counts kept feedback into tiles that open their first finding, including in compact mode', () => {
    const html = render(<ReportOverview questions={questions} onSelect={() => {}} />);
    expect(html.match(/data-variant="raised"/g)).toHaveLength(1);
    expect(html).toContain('已回答 3 道');
    expect(html).toContain('2 道主问题 · 2 次追问');
    expect(html).toContain('aria-label="已展现 1 条，定位到第一条"');
    expect(html).toContain('aria-label="待补强 2 条，定位到第一条"');
    expect(html).toMatch(/disabled="" aria-label="待澄清 0 条"/);

    const compactHtml = render(
      <ReportOverview compact questions={questions} onSelect={() => {}} />,
    );
    expect(compactHtml).toContain('aria-label="已展现 1 条，定位到第一条"');
    expect(compactHtml).toContain('aria-label="待补强 2 条，定位到第一条"');
    expect(compactHtml).toContain('待澄清');
  });
  const item = (
    key: string,
    activity: ReviewActionItem['activity'],
    findingIds: string[],
    fields: Partial<ReviewActionItem> = {},
  ): ReviewActionItem => ({
    key,
    activity,
    findingIds,
    questionIds: [],
    reason: null,
    state: 'pending',
    ...fields,
  });
  it('lists the planner’s order with reasons, merged questions and skill', () => {
    const html = render(
      <ReportOverview
        questions={questions}
        ranking="planned"
        actions={[
          item('re_answer:f4', 're_answer', ['f4'], { reason: '先整理批大小的说法。' }),
          item('learn:cache', 'learn', ['f2', 'f9']),
        ]}
        onSelect={() => {}}
      />,
    );
    expect(html).toContain('本场后续行动');
    expect(html.indexOf('重新回答')).toBeLessThan(html.indexOf('针对性学习'));
    expect(html).toContain('看反馈');
    expect(html).toContain('主问题 1 · 追问 1 · 线上问题排查');
    expect(html).toContain('先整理批大小的说法。');
    expect(html).toContain('主问题 1 · 缓存一致性');
    expect(html).not.toContain('显示其余');
    expect(html).not.toContain('正在按准备路线排序');
  });
  it('leaves out done actions, counts them, and says while the planner is still ranking', () => {
    const html = render(
      <ReportOverview
        questions={questions}
        ranking="pending"
        actions={[
          item('learn:cache', 'learn', ['f2']),
          item('re_answer:f4', 're_answer', ['f4'], { state: 'resolved' }),
          item('supply_facts:f8', 'supply_facts', ['f8']),
        ]}
        onSelect={() => {}}
      />,
    );
    expect(html).not.toContain('重新回答');
    expect(html).toContain('另有 1 项已完成或经复测补上');
    expect(html).toContain('学习规划正在按准备路线排序…');
    const allDone = render(
      <ReportOverview
        questions={questions}
        actions={[item('learn:cache', 'learn', ['f2'], { state: 'resolved' })]}
        onSelect={() => {}}
      />,
    );
    expect(allDone).toContain('本场的行动都已完成。');
  });
  it('folds a long action list and says when there is nothing to follow up', () => {
    const many = Array.from({ length: 7 }, (_, i) => item('learn:s' + i, 'learn', ['f2']));
    expect(
      render(<ReportOverview questions={questions} actions={many} onSelect={() => {}} />),
    ).toContain('显示其余 2 项');
    expect(render(<ReportOverview questions={questions} onSelect={() => {}} />)).toContain(
      '本场没有需要跟进的行动。',
    );
  });
});

it('keeps an actionable verified quote with its question and offers a return to the project', () => {
  const original = finding('lead', {
    verdict: 'revise',
    issueType: 'knowledge_gap',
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
  });
  const html = render(
    <ReportReader
      projectId="p1"
      reviewId="r1"
      questions={[
        question('previous', 1, 0, []),
        { ...question('q1', 2, 0, [original]), answerIds: [utterance] },
      ]}
      speech={[{ id: utterance, role: 'candidate', text: '先删缓存再写库' }]}
      actions={[
        {
          key: 'learn:cache',
          activity: 'learn',
          findingIds: ['lead'],
          questionIds: ['q1'],
          state: 'pending',
          reason: null,
        },
      ]}
    />,
  );
  expect(html).not.toContain('先补这一点');
  expect(html).toContain('本题反馈');
  expect(html).toContain('aria-pressed="true" aria-label="主问题 2，待练习 1"');
  expect(html).toContain('查看问答全文');
  expect(html).toContain('先删缓存再写库');
  expect(html).toContain('今天先到这');
  expect(html).toContain('/projects/p1?finishedReview=r1');
});

describe('QuestionNav', () => {
  it('groups follow-ups under their main question and marks each question’s feedback', () => {
    const html = render(<QuestionNav questions={questions} current="q2" onSelect={() => {}} />);
    expect(html).toContain('主问题 1 · 缓存一致性');
    expect(html).toContain('主问题 2 · 消息幂等');
    expect(html).toContain('aria-pressed="false" aria-label="主问题 1，待练习 1、已展现 1"');
    expect(html).toContain('aria-pressed="true" aria-label="主问题 1 · 追问 1，待练习 1"');
    expect(html).toContain('aria-label="主问题 1 · 追问 2，表现扎实 · 暂无明显硬伤"');
    expect(html).toContain('aria-label="主问题 2，未作答"');
  });
  it('describes questions without feedback instead of leaving them blank', () => {
    expect(questionStatusText(questions[2]!)).toBe('表现扎实 · 暂无明显硬伤');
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
  it('separates a failed material audit from candidate clarification', () => {
    const entry = finding('bad-citation', {
      verdict: 'insufficient_evidence',
      claim: '',
      materialUnverified: true,
      reason: '题面材料不足以判断这一点，本条不计入练习结果。',
    });
    const html = render(
      <FindingCard
        entry={entry}
        selected={false}
        index={0}
        onLocate={() => {}}
        supplementEntry={<button>补充</button>}
      />,
    );
    expect(html).toContain('材料未核实');
    expect(html).not.toContain('补充');
    expect(questionStatusText(question('qa', 1, 0, [entry]))).toBe('材料未核实');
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

describe('ReportReader actions on feedback cards', () => {
  const twoGaps = [
    question('q1', 1, 0, [
      finding('g1', { issueType: 'knowledge_gap', skill: '缓存一致性', action: learn }),
      finding('g2', { issueType: 'knowledge_gap', skill: '缓存一致性', action: learn }),
    ]),
  ];
  const render2 = (state: ReviewActionItem['state'], completed?: boolean) =>
    render(
      <ReportReader
        projectId="00000000-0000-4000-8000-000000000000"
        reviewId="00000000-0000-4000-8000-000000000001"
        questions={twoGaps}
        lessonResumes={
          completed === undefined
            ? {}
            : {
                g1: {
                  projectId: 'project',
                  lessonId: 'remedial',
                  position: { stepId: 'part', step: 1, total: 3, finished: false },
                  completedAt: completed ? new Date() : null,
                },
              }
        }
        speech={[]}
        actions={[
          {
            key: 'learn:cache',
            activity: 'learn',
            findingIds: ['g1', 'g2'],
            questionIds: ['q1'],
            reason: null,
            state,
          },
        ]}
      />,
    );
  it('offers one lesson per skill and points the merged suggestion to it', () => {
    const html = render2('pending');
    // The overview locates feedback. Only the action on the finding starts the course.
    expect(html.match(/开始短课/g)).toHaveLength(1);
    expect(html).toContain('看反馈 · 针对性学习');
    expect(html).toContain('与主问题 1 合并为一节短课');
    expect(html).not.toContain('复测已补上');
  });
  it('opens the existing remedial lesson from a finding even after its reader returns to step one', () => {
    expect(render2('pending', false)).toContain('继续短课');
    const completed = render2('pending', true);
    expect(completed).not.toContain('开始短课');
    expect(completed).toContain('回看短课');
    expect(completed).toContain('href="/projects/project/lessons/remedial?step=part"');
    expect(render2('resolved', true)).not.toContain('继续短课');
  });
  it('marks the cards of an action a retake filled', () => {
    const html = render2('resolved');
    expect(html).toContain('aria-label="主问题 1，复测已补上"');
    expect(html).not.toContain('aria-label="主问题 1，待练习');
    expect(html).toContain('本场的行动都已完成。');
    expect(html).not.toContain('开始短课');
  });
});

describe('AnswerComparison', () => {
  const criteria = [{ criterionId: 'cache', description: '解释重试后何时读取新价' }];
  const evidence = [
    {
      revisionId: utterance,
      utteranceId: utterance,
      charStart: 1,
      charEnd: 3,
      quote: '缓存',
    },
  ];
  const side: ReturnType<typeof comparisonSide> = {
    reportId: 'before',
    qaId: 'qa1',
    question: '何时能读取新价？',
    answer: '等缓存过期',
    answerIds: [utterance],
    criteria,
    findings: [finding('f-before', { criterionId: 'cache', evidence, issueType: 'knowledge_gap' })],
    rubric: '1',
    questionsVersion: '1',
    completedAt: null,
  };
  const after = {
    ...side,
    reportId: 'after',
    answer: '重试成功后读主库',
    findings: [
      finding('f-after', {
        criterionId: 'cache',
        evidence: [{ ...evidence[0]!, charStart: 0, charEnd: 4, quote: '重试成功' }],
      }),
    ],
  };
  const show = (current: typeof after) =>
    render(<AnswerComparison projectId="p1" view={alignAnswers(side, current)} />);
  it('surfaces a verified change for the same question and rubric', () => {
    const html = show(after);
    expect(html).toContain('这次讲清了什么');
    expect(html.match(/定位回答原话/g)).toHaveLength(2);
    expect(html).toContain('查看完整回答');
    expect(html).toContain('/projects/p1/reviews/after#f-f-after');
    expect(html).toContain('/projects/p1?finishedReview=after');
  });
  it('avoids implying improvement when versions or evidence do not support a comparison', () => {
    expect(show({ ...after, answerIds: ['different-utterance'] })).not.toContain('这次讲清了什么');
    expect(show({ ...after, answer: '另一段回答' })).not.toContain('这次讲清了什么');
    expect(show({ ...after, rubric: '2' })).not.toContain('这次讲清了什么');
    expect(show({ ...after, findings: [] })).not.toContain('这次讲清了什么');
    expect(
      show({
        ...after,
        findings: [finding('withdrawn', { criterionId: 'cache', verdict: 'withdraw', evidence })],
      }),
    ).not.toContain('这次讲清了什么');
  });
});

it('opens the answered question when a full interview started with a skip', () => {
  const html = render(
    <ReportReader
      projectId="p"
      reviewId="r"
      questions={[
        question('skipped', 1, 0, [], false),
        { ...question('answered', 2, 0, []), answerIds: [utterance] },
      ]}
      speech={[{ id: utterance, role: 'candidate', text: '重试沿用同一个请求号。' }]}
    />,
  );
  expect(html).toContain('重试沿用同一个请求号。');
  expect(html).toContain('主问题 1，未作答');
  expect(html).toContain('lg:grid-cols-');
  expect(html).not.toContain('580px');
});

it('renders Top 拒录风险 summary, StrongHireDiff coach card, and xl sticky transcript pane when coachSummary is provided', () => {
  const html = render(
    <ReportReader
      projectId="p1"
      reviewId="r1"
      questions={[{ ...question('q1', 1, 0, [finding('f1')]), answerIds: [utterance] }]}
      speech={[{ id: utterance, role: 'candidate', text: '我通过分层排查定位了线上抖动。' }]}
      coachSummary={{
        overallVerdict: 'borderline',
        topRejectionRisks: ['缺少异常回滚与指标监控设计'],
        topStrengths: ['排查路径清晰'],
        byQuestion: {
          q1: {
            qaItemId: 'q1',
            barSignal: {
              verdict: 'borderline',
              targetLevel: 'senior',
              rejectionRisk: '未交代监控告警与回滚闭环',
            },
            deliveryCheck: {
              starComplete: true,
              ownership: 'clear_i',
              structureTip: '补充上线后量化指标变化。',
            },
            strongRewrite: {
              outline: ['定位根因', '补充回滚兜底'],
              spokenScript: '我首先用分层指标定位了抖动根因，并同步建立了自动回滚机制。',
              deltaNote: '补齐回滚与量化验收。',
            },
          },
        },
      }}
    />,
  );
  expect(html).toContain('Top 拒录风险');
  expect(html).toContain('缺少异常回滚与指标监控设计');
  expect(html).toContain('排查路径清晰');
  expect(html).toContain('高分参考改写');
  expect(html).toContain('我通过分层排查定位了线上抖动。');
  expect(html).toContain('xl:sticky');
});

it('replaces the URL fragment with history.replaceState instead of pushing browser history', () => {
  const replaceState = vi.fn();
  vi.stubGlobal('window', { history: { replaceState } });
  try {
    replaceReportHash('f-123');
    expect(replaceState).toHaveBeenCalledWith(null, '', '#f-123');
  } finally {
    vi.unstubAllGlobals();
  }
});
