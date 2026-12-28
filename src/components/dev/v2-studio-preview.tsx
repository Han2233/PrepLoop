'use client';

import { useMemo, useRef, useState } from 'react';
import type { FlowDiagram } from '@/lib/flow-diagram';
import type {
  BudgetSimDiagram,
  InterleavingDiagram,
  PipelineProbeDiagram,
} from '@/lib/interactive-lesson';
import type { LessonV2Meta } from '@/lib/lesson-v2';
import type { BarSignal, DeliveryCheck, StrongRewrite } from '@/lib/review-coach';
import type { ReportQuestion, ReportSpeech } from '@/lib/review-detail';
import type { ScratchpadMode } from '@/lib/role-archetype';
import { ScratchpadPanel } from '../interviews/scratchpad-panel';
import { FlowFigure } from '../lessons/flow-graphic';
import { BudgetSimulator } from '../lessons/simulators/budget-simulator';
import { DrillCardView } from '../lessons/simulators/drill-card-view';
import { InterleavingSimulator } from '../lessons/simulators/interleaving-simulator';
import { PipelineProbe } from '../lessons/simulators/pipeline-probe';
import { AudioTimeline } from '../review/audio-timeline';
import { StrongHireDiff } from '../review/strong-hire-diff';
import { Card } from '../ui/card';

// Fictional cross-role internet examples for reviewing v2 components in both themes.

const interleavingSample: InterleavingDiagram = {
  kind: 'interleaving',
  title: '并发更新下的缓存竞态（后端工程）',
  actors: ['写请求（改价）', '读请求（查价）'],
  initialState: {
    数据库价格: '18 元',
    缓存价格: '18 元',
  },
  schedules: [
    {
      id: 'delete-first',
      label: '先删缓存再写库（风险）',
      summary: '写请求先删缓存后尚未提交，读请求穿透读到旧值并回填缓存，造成长期脏读。',
      steps: [
        {
          actor: 0,
          action: '删除缓存中的商品价格键',
          stateChanges: { 缓存价格: '已失效' },
        },
        {
          actor: 1,
          action: '缓存未命中，读取数据库旧值 18 元并回填',
          stateChanges: { 缓存价格: '18 元（旧值）' },
        },
        {
          actor: 0,
          action: '提交事务，把数据库价格更新为 20 元',
          stateChanges: { 数据库价格: '20 元' },
          anomaly: '缓存停留旧值 18 元，与数据库 20 元不一致，直到过期才恢复。',
        },
      ],
    },
    {
      id: 'db-first',
      label: '先写库再删缓存（推荐）',
      summary: '先提交数据库再失效缓存，配合补偿重试与合理 TTL，可将脏窗口压缩到极小范围。',
      steps: [
        {
          actor: 0,
          action: '提交事务，把数据库价格更新为 20 元',
          stateChanges: { 数据库价格: '20 元' },
        },
        {
          actor: 0,
          action: '删除缓存中的商品价格键',
          stateChanges: { 缓存价格: '已失效' },
        },
        {
          actor: 1,
          action: '缓存未命中，读取数据库新值 20 元并回填',
          stateChanges: { 缓存价格: '20 元' },
        },
      ],
    },
  ],
  caption: '对比两种并发交错顺序对缓存与数据库一致性的影响。',
};

const budgetSample: BudgetSimDiagram = {
  kind: 'budget_sim',
  title: 'RAG 召回质量与成本权衡（AI 应用 / 商业化 ROI）',
  controls: [
    {
      id: 'topK',
      label: '召回片段数（Top-K）',
      unit: '条',
      min: 2,
      max: 16,
      step: 2,
      defaultValue: 6,
    },
    {
      id: 'chunkTokens',
      label: '单片段长度',
      unit: 'tokens',
      min: 150,
      max: 600,
      step: 50,
      defaultValue: 300,
    },
  ],
  metrics: [
    {
      id: 'p95Latency',
      label: '估算首字延迟（P95）',
      unit: 'ms',
      formula: {
        op: 'linear',
        base: 420,
        terms: [
          { controlId: 'topK', weight: 65 },
          { controlId: 'chunkTokens', weight: 0.9 },
        ],
      },
      threshold: { warnAbove: 1350 },
    },
    {
      id: 'recallCoverage',
      label: '证据覆盖率',
      unit: '%',
      formula: {
        op: 'clamp',
        base: 58,
        terms: [
          { controlId: 'topK', weight: 3.2 },
          { controlId: 'chunkTokens', weight: 0.03 },
        ],
        min: 50,
        max: 98,
      },
      threshold: { warnBelow: 72 },
    },
    {
      id: 'costPer1k',
      label: '每千次问答成本',
      unit: '元',
      formula: {
        op: 'linear',
        base: 1.5,
        terms: [
          { controlId: 'topK', weight: 0.45 },
          { controlId: 'chunkTokens', weight: 0.006 },
        ],
      },
      threshold: { warnAbove: 8 },
    },
  ],
  takeaway:
    '面试中讲 RAG 或业务投放预算时，先给 SLA 延迟与单次成本红线，再说明如何用重排（Rerank）在低 Top-K 下稳住召回覆盖率。',
  caption: '拖动参数观察延迟、覆盖率与成本的联动阈值。',
};

const pipelineSample: PipelineProbeDiagram = {
  kind: 'pipeline_probe',
  title: '活动转化漏斗排障（产品增长 / 数据分析）',
  stages: [
    { id: 'exposure', label: '首页曝光', role: '投放触达与分流' },
    { id: 'click', label: '卡片点击', role: '素材承接与跳转' },
    { id: 'landing', label: '落地页加载', role: '端内渲染与鉴权' },
    { id: 'submit', label: '下单转化', role: '支付与履约确认' },
  ],
  scenarios: [
    {
      id: 'ios-drop',
      label: '新版本转化腰斩',
      symptom: '大盘曝光和点击率持平，但整体下单转化率较上周下跌 42%，主要集中在 iOS 端。',
      culpritStageId: 'landing',
      diagnosis:
        '点击率正常说明素材与流量质量未变；落地页阶段因新版鉴权参数未透传导致白屏跳出，阻断了后续下单。',
      hops: [
        {
          stageId: 'exposure',
          status: 'ok',
          input: '日曝光 120 万次，各端流量配比稳定',
          output: '实验组与对照组曝光量偏差 < 1%',
        },
        {
          stageId: 'click',
          status: 'ok',
          input: '曝光 120 万次',
          output: '点击率 6.4%（环比 +0.1pp），跳转协议正常发出',
        },
        {
          stageId: 'landing',
          status: 'dropped',
          input: '点击进入 7.68 万次',
          output: 'iOS 端首屏渲染成功率跌至 38%，鉴权回调缺失导致直接退出',
        },
        {
          stageId: 'submit',
          status: 'ok',
          input: '成功进入下单页的会话',
          output: '到达下单页后的支付转化率维持 29%，支付渠道无异常',
        },
      ],
    },
  ],
  caption: '按环节排查输入与输出，定位指标异动的真实断点。',
};

const branchFlowSample: FlowDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'req', label: '用户发布内容', role: 'person' },
    { id: 'risk', label: '实时风控打分', detail: '规则 + 模型', role: 'decision' },
    { id: 'pass', label: '直接放行', role: 'outcome' },
    { id: 'queue', label: '人工复核队列', detail: '高风险灰名单', role: 'queue' },
    { id: 'notify', label: '回写审核结果', role: 'service' },
  ],
  edges: [
    { from: 'req', to: 'risk' },
    { from: 'risk', to: 'pass', label: '低风险' },
    { from: 'risk', to: 'queue', label: '高风险', dashed: true },
    { from: 'queue', to: 'notify', label: '复核完成' },
  ],
  branches: [
    {
      id: 'normal',
      label: '低风险直通路径',
      activeIds: ['req', 'risk', 'pass', 'req>risk', 'risk>pass'],
      note: '低风险内容直接放行，保证发布 P99 延迟稳定。',
    },
    {
      id: 'review',
      label: '高风险复核降级路径',
      activeIds: ['req', 'risk', 'queue', 'notify', 'req>risk', 'risk>queue', 'queue>notify'],
      note: '命中心智或合规风险时进入异步队列，避免阻塞主链路。',
    },
  ],
  caption: '支持按业务分支高亮核心路径，无需额外调用模型重绘。',
};

const sampleBarSignal: BarSignal = {
  verdict: 'borderline',
  targetLevel: 'senior',
  rejectionRisk: '说明了优化方向，但缺少个人主导决策的量化对比与回滚兜底方案。',
};

const sampleDeliveryCheck: DeliveryCheck = {
  starComplete: false,
  ownership: 'mixed',
  structureTip:
    '先给 1 句话业务结果，再拆「瓶颈定位 → 方案取舍 → 上线护栏」，把“我们”换成你的具体动作。',
};

const sampleStrongRewrite: StrongRewrite = {
  outline: [
    '结论先行：将核心接口 P95 延迟从 680ms 压到 210ms，峰值错误率保持 < 0.05%。',
    '定位与取舍：用火焰图确认热点 Key 序列化占比 54%，在本地缓存与分布式限流间选了二级缓存 + 主动刷新。',
    '灰度与兜底：按 5% → 30% → 100% 放量，配置降级开关与命中率告警，确保异常 1 分钟内回滚。',
  ],
  spokenScript:
    '这个项目我负责核心详情页的性能治理。当时大促压测 P95 达到 680ms，我先用 Trace 和火焰图拆分耗时，发现 54% 卡在热点商品的重复反序列化。对比直接加机器和引入本地缓存两个方案后，我主导落地了进程内 LRU 加短 TTL 的二级缓存，并用单飞合并防击穿。上线按 5%、30%、100% 灰度并配了一键降级开关，最终 P95 降到 210ms，机器成本省了 28%。',
  deltaNote: '补齐了瓶颈归因数据、方案对比依据和灰度兜底动作，明确区分了个人职责。',
};

const sampleSpeech: ReportSpeech[] = [
  {
    id: 'sp-1',
    role: 'interviewer',
    text: '你提到重构了搜索召回链路，能讲讲当时的取舍和线上验证结果吗？',
    range: { startMs: 0, endMs: 12000, precision: 'segment' },
  },
  {
    id: 'sp-2',
    role: 'candidate',
    text: '我们当时发现长尾词召回率不够高，就加了一路向量检索，后面效果好了不少。',
    range: { startMs: 12000, endMs: 42000, precision: 'segment' },
  },
];

const sampleQuestions: ReportQuestion[] = [
  {
    id: 'qa-1',
    main: 1,
    followUp: 0,
    focus: '搜索召回取舍与量化验证',
    questionIds: ['sp-1'],
    answerIds: ['sp-2'],
    answered: true,
    findings: [],
  },
];

const sampleLessonV2: LessonV2Meta = {
  version: 2,
  format: 'drill_card',
  pitch60s:
    '回答系统权衡或业务方案题时，用「约束红线 → 关键取舍 → 护栏与复盘」三段式：先说清楚延迟、成本或合规红线；再对比两种备选方案并给出量化依据；最后补上灰度验证、监控告警和回滚预案。',
  interviewTraps: [
    {
      trapQuestion: '如果新方案上线后核心指标涨了，但客诉率上升 0.3%，你怎么决策？',
      weakAnswer: '核心指标涨了说明方向是对的，可以先观察几天看看客诉会不会自己降下来。',
      strongAnswer:
        '先对照上线前约定的护栏指标阈值：若 0.3% 超出容忍上限，立即止血回滚或按人群切流，再按客诉原因分层定位是误触发还是体验断层，修复后再做小流量复测。',
      why: '考察你是否具备护栏指标意识与止损纪律，而非只盯单一北极星指标。',
    },
    {
      trapQuestion: '这个结论是你自己推出来的，还是团队一起讨论定的？',
      weakAnswer: '大家开会一起聊的，我主要负责把最后定下来的方案落地。',
      strongAnswer:
        '数据拆解和两套备选方案的 ROI 测算由我完成，评审会上我主推了低风险分阶段方案并对齐了研发排期，最终由我负责灰度监控和复盘结论。',
      why: '面试官需要确认你的真实 Ownership，避免把团队功劳泛化成个人能力。',
    },
  ],
  speakBackDrill: {
    prompt: '请用 60 秒口述一次你在项目中做过的关键方案取舍，包含约束条件、备选对比和上线护栏。',
    keySignals: ['明确约束红线', '备选方案对比', '个人主导动作', '灰度与回滚护栏'],
    sampleStrongAnswer:
      '在大促前我们面临详情页 P95 超标 680ms 且预算不能扩容的约束。我先做耗时拆解定位到热点反序列化占 54%，对比了纯扩容与二级缓存两个方案，最终主导上线进程内缓存加单飞防击穿，并通过 5% 到 100% 灰度和一键降级开关兜底，上线后 P95 降到 210ms 且零故障。',
  },
};

export function V2StudioPreview() {
  const [scratchpadMode, setScratchpadMode] = useState<ScratchpadMode>('code_sql');
  const [scratchpadValue, setScratchpadValue] = useState(
    "SELECT user_id, COUNT(*) AS orders\nFROM order_events\nWHERE created_at >= CURRENT_DATE - INTERVAL '7 days'\nGROUP BY user_id;",
  );
  const [includeScratchpad, setIncludeScratchpad] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [selection, setSelection] = useState('');
  const byId = useMemo(() => new Map(sampleSpeech.map((item) => [item.id, item])), []);

  return (
    <div className="grid min-w-0 gap-6 p-4 sm:p-5">
      <div className="grid min-w-0 gap-3">
        <h4 className="text-meta text-muted-foreground font-semibold">
          1. 四类通用声明式微模拟器（跨岗位）
        </h4>
        <Card className="overflow-hidden p-0">
          <InterleavingSimulator diagram={interleavingSample} />
        </Card>
        <Card className="overflow-hidden p-0">
          <BudgetSimulator diagram={budgetSample} />
        </Card>
        <Card className="overflow-hidden p-0">
          <PipelineProbe diagram={pipelineSample} />
        </Card>
        <FlowFigure diagram={branchFlowSample} />
      </div>

      <div className="grid min-w-0 gap-3">
        <h4 className="text-meta text-muted-foreground font-semibold">
          2. 强答对照（StrongHireDiff）与可点选倍速时间轴（AudioTimeline）
        </h4>
        <StrongHireDiff
          barSignal={sampleBarSignal}
          deliveryCheck={sampleDeliveryCheck}
          strongRewrite={sampleStrongRewrite}
          originalAnswer="当时详情页有点慢，我们加了缓存以后快了很多，后面大促也扛住了。"
        />
        <AudioTimeline
          recordingId="dev-preview-sample"
          audioRef={audioRef}
          speech={sampleSpeech}
          questions={sampleQuestions}
          byId={byId}
          position={15000}
          current={[sampleSpeech[1]!]}
          selection={selection}
          onSelect={setSelection}
          onClock={() => {}}
          onReady={() => {}}
        />
      </div>

      <div className="grid min-w-0 gap-3">
        <h4 className="text-meta text-muted-foreground font-semibold">
          3. 通用工作台草稿板（ScratchpadPanel）
        </h4>
        <ScratchpadPanel
          mode={scratchpadMode}
          onModeChange={setScratchpadMode}
          value={scratchpadValue}
          onChange={setScratchpadValue}
          includeWithAnswer={includeScratchpad}
          onIncludeChange={setIncludeScratchpad}
        />
      </div>

      <div className="grid min-w-0 gap-3">
        <h4 className="text-meta text-muted-foreground font-semibold">
          4. 速记演练卡（DrillCardView）与 60 秒口述通关（SpeakBackFinale）
        </h4>
        <DrillCardView
          lessonId="dev-preview-lesson"
          title="高风险改动下的权衡与护栏设计"
          v2={sampleLessonV2}
          summary="速记演练卡模式把核心口述框架、面试官高频追问与 60 秒口述核对收拢在一屏内，适合考前冲刺与快速复测。"
          practiceHref="/dev/ui#v2-studio"
          practiceLabel="去同题实战 / 复测"
        />
      </div>
    </div>
  );
}
