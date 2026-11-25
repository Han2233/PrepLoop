'use client';

import { Moon, RefreshCw, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  ReportFinding,
  ReportQuestion,
  ReportSpeech,
  ReviewActionItem,
} from '@/lib/review-detail';
import { ReportReader } from '../review/report-reader';
import { Button } from '../ui/button';

// A fictional review for checking the review page layout (O1-29). Offline reviews keep no
// feedback, so this is where the feedback cards, overview and question picker can be seen.
const lines: [role: string, text: string, startMs: number, endMs: number][] = [
  ['interviewer', '商品详情页加了 Redis 缓存后，你怎么保证缓存和数据库一致？', 0, 6000],
  [
    'candidate',
    '我们是先删缓存再写库，写完以后再删一次，中间隔几百毫秒，这样基本能保证读到新值。',
    7000,
    21000,
  ],
  ['interviewer', '如果第二次删除失败了呢？', 22000, 25000],
  ['candidate', '那就等过期，我们过期时间设的是十分钟。', 26000, 32000],
  ['interviewer', '中间隔几百毫秒，这个时间是怎么定的？', 33000, 37000],
  ['candidate', '嗯，大概是看接口耗时吧，具体我记不太清了。', 38000, 44000],
  ['interviewer', '讲一次你排查线上慢接口的经历。', 46000, 50000],
  [
    'candidate',
    '订单列表接口很慢，我先看慢查询日志，发现循环里逐条查商品。我们改成按订单批量查询，P95 从大约 800 毫秒降到 120 毫秒。',
    51000,
    72000,
  ],
  ['interviewer', '批量查询每批多少条？', 73000, 76000],
  ['candidate', '按分页大小来，一页 20 条……不对，后来是固定每批 100 条。', 77000, 86000],
  ['interviewer', '消息重复投递时，你怎么保证扣库存只执行一次？', 88000, 94000],
];
const speech: ReportSpeech[] = lines.map(([role, text, startMs, endMs], i) => ({
  id: 'u' + (i + 1),
  role,
  text,
  range: { startMs, endMs, precision: 'segment' },
}));

function quote(utteranceId: string, text: string) {
  const charStart = speech.find((u) => u.id === utteranceId)!.text.indexOf(text);
  return {
    revisionId: 'r1',
    utteranceId,
    charStart,
    charEnd: charStart + text.length,
    quote: text,
  };
}
function finding(id: string, fields: Partial<ReportFinding>): ReportFinding {
  return {
    id,
    verdict: 'keep',
    claim: '',
    issueType: null,
    skill: null,
    criterion: null,
    evidence: [],
    sources: [],
    reason: null,
    action: null,
    ...fields,
  };
}

const questions: ReportQuestion[] = [
  {
    id: 'q1',
    main: 1,
    followUp: 0,
    focus: '缓存一致性',
    questionIds: ['u1'],
    answerIds: ['u2'],
    answered: true,
    findings: [
      finding('f1', {
        skill: '缓存与数据库一致性',
        claim: '回答说明了延迟双删的做法和两次删除之间的间隔。',
        evidence: [quote('u2', '先删缓存再写库，写完以后再删一次')],
        criterion: '说明更新数据库与删除缓存的先后顺序',
        reason: '原话包含两次删除及其先后顺序。',
      }),
      finding('f2', {
        issueType: 'knowledge_gap',
        skill: '缓存与数据库一致性',
        claim:
          '回答认为隔几百毫秒再删一次“基本能保证读到新值”，没有说明并发读在两次删除之间回填旧值的情况。',
        evidence: [quote('u2', '这样基本能保证读到新值')],
        criterion: '说明并发读写下缓存可能回填旧值的时机',
        sources: [
          {
            id: 's1',
            title: '缓存更新策略',
            url: 'https://example.com/cache-update',
            text: '读请求在删除缓存后读到旧值并回填，会让旧值在过期前一直有效。',
          },
        ],
        reason: '原话只说明了间隔，没有覆盖并发读回填的情况。',
        action: {
          type: 'learn',
          instruction: '学习并发读在删除缓存前后回填旧值的时机，再用原题复测。',
        },
      }),
    ],
  },
  {
    id: 'q2',
    main: 1,
    followUp: 1,
    focus: '缓存一致性',
    questionIds: ['u3'],
    answerIds: ['u4'],
    answered: true,
    findings: [
      finding('f3', {
        issueType: 'knowledge_gap',
        skill: '缓存与数据库一致性',
        claim: '回答把第二次删除失败的处理交给过期时间，没有说明过期前读到旧值的影响和补偿方式。',
        evidence: [quote('u4', '那就等过期，我们过期时间设的是十分钟')],
        demonstration: {
          premise: '价格从 18 元改为 20 元，第二次删除失败，缓存过期时间 10 分钟。',
          steps: '删除失败后缓存仍是 18 元；10 分钟内的读请求都命中缓存。',
          result: '过期前最多 10 分钟内都读到 18 元。',
        },
        reason: '推演可复算，保留。',
        action: { type: 'learn', instruction: '学习删除失败后的重试或订阅变更日志等补偿方式。' },
      }),
    ],
  },
  {
    id: 'q3',
    main: 1,
    followUp: 2,
    focus: '缓存一致性',
    questionIds: ['u5'],
    answerIds: ['u6'],
    answered: true,
    findings: [
      finding('f4', {
        verdict: 'insufficient_evidence',
        reason: '回答只说记不太清，不能据此判断是否了解间隔的取值依据。',
      }),
      finding('f5', {
        verdict: 'withdraw',
        reason: '草稿把“记不太清”当成不了解，与核验规则不符，已撤回。',
      }),
    ],
  },
  {
    id: 'q4',
    main: 2,
    followUp: 0,
    focus: '线上问题排查',
    questionIds: ['u7'],
    answerIds: ['u8'],
    answered: true,
    findings: [
      finding('f6', {
        skill: '线上问题排查经历',
        claim: '回答给出了排查顺序，并用改动前后的 P95 说明了效果。',
        evidence: [quote('u8', 'P95 从大约 800 毫秒降到 120 毫秒')],
        criterion: '讲清排查顺序与证据，用前后数据说明效果',
        reason: '原话包含排查步骤和量化结果。',
      }),
      finding('f7', {
        verdict: 'revise',
        issueType: 'missing_project_detail',
        skill: '说清本人负责的部分',
        claim: '回答说“我们改成按订单批量查询”，没有说明你本人负责的部分。',
        evidence: [quote('u8', '我们改成按订单批量查询')],
        criterion: '区分团队工作和本人负责的部分',
        reason: '草稿原写“没有说明排查方法”，与原话不符，修正为本人贡献不清。',
        action: { type: 'supply_facts', instruction: '补充你本人在排查和改动中负责的部分。' },
      }),
    ],
  },
  {
    id: 'q5',
    main: 2,
    followUp: 1,
    focus: '线上问题排查',
    questionIds: ['u9'],
    answerIds: ['u10'],
    answered: true,
    findings: [
      finding('f8', {
        issueType: 'unclear_expression',
        skill: '线上问题排查经历',
        claim: '回答先说按分页大小，又改为固定每批 100 条，没有说明最终采用的是哪一种。',
        evidence: [quote('u10', '按分页大小来，一页 20 条……不对，后来是固定每批 100 条')],
        criterion: '说明批大小的取值与依据',
        reason: '前后两种说法并存，保留。',
        action: { type: 're_answer', instruction: '整理后重新回答：说明最终的批大小和依据。' },
      }),
    ],
  },
  {
    id: 'q6',
    main: 3,
    followUp: 0,
    focus: '消息幂等',
    questionIds: ['u11'],
    answerIds: [],
    answered: false,
    findings: [],
  },
];

// The learning planner's order with its reasons (O1-17): both study suggestions on the cache
// skill are merged into one lesson.
const actions: ReviewActionItem[] = [
  {
    key: 'learn:cache',
    activity: 'learn',
    findingIds: ['f2', 'f3'],
    questionIds: ['q1', 'q2'],
    reason: '缓存一致性是准备路线第 1 个方向，两处缺口都落在这项技能上，先学这一节短课。',
    state: 'pending',
  },
  {
    key: 're_answer:f8',
    activity: 're_answer',
    findingIds: ['f8'],
    questionIds: ['q5'],
    reason: '批大小的两种说法并存，整理后重新回答这道追问。',
    state: 'pending',
  },
  {
    key: 'supply_facts:f7',
    activity: 'supply_facts',
    findingIds: ['f7'],
    questionIds: ['q4'],
    reason: '本人负责的部分只需补充几句，可以随时完成。',
    state: 'pending',
  },
];

const sampleProject = '00000000-0000-4000-8000-000000000000';

export function ReviewPagePreview() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  // Like the page's refresh while an analysis is pending: fresh copies of the same report.
  const [refreshing, setRefreshing] = useState(false);
  const [report, setReport] = useState({ questions, speech });
  useEffect(() => {
    if (!refreshing) return;
    const timer = window.setInterval(() => setReport(structuredClone({ questions, speech })), 2500);
    return () => window.clearInterval(timer);
  }, [refreshing]);
  return (
    <div className="grid min-w-0 gap-3">
      <div role="group" aria-label="预览主题" className="flex flex-wrap gap-2">
        {(['light', 'dark'] as const).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={theme === value ? 'soft' : 'secondary'}
            aria-pressed={theme === value}
            onClick={() => setTheme(value)}
          >
            {value === 'light' ? <Sun aria-hidden /> : <Moon aria-hidden />}
            {value === 'light' ? '浅色' : '深色'}
          </Button>
        ))}
        <Button
          size="sm"
          variant={refreshing ? 'soft' : 'secondary'}
          aria-pressed={refreshing}
          onClick={() => setRefreshing(!refreshing)}
        >
          <RefreshCw aria-hidden />
          模拟排队时的自动刷新
        </Button>
      </div>
      <section
        aria-label={'复盘页 · ' + (theme === 'light' ? '浅色' : '深色')}
        data-preview-theme={theme}
        className="rounded-card border-border bg-background text-foreground grid min-w-0 gap-4 border p-4 sm:p-6"
      >
        <p className="text-caption text-subtle-foreground">虚构示例 · 后端开发模拟面试复盘</p>
        <ReportReader
          projectId={sampleProject}
          reviewId={sampleProject}
          questions={report.questions}
          speech={report.speech}
          actions={actions}
          ranking="planned"
          retakeControls={Object.fromEntries(
            questions
              .filter((q) => q.answered)
              .map((q) => [
                q.id,
                <Button key={q.id} size="sm" variant="secondary">
                  重新回答
                </Button>,
              ]),
          )}
        />
      </section>
    </div>
  );
}
