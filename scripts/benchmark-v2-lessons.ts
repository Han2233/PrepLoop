import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { loadEnvConfig } from '@next/env';
import type { RoleArchetype } from '../src/lib/role-archetype';
import { DeepSeekTransport } from '../src/server/ai/deepseek';
import { FakeLLM } from '../src/server/ai/fake';
import { createModelAdapter } from '../src/server/ai/model';
import { getEnv } from '../src/server/env';
import type { LessonV2Format } from '../src/server/agents/tutor/compose-v2';
import type { prepareLesson } from '../src/server/pipelines/lesson';
import {
  runV2LessonPipeline,
  type SanityOutcome,
} from '../src/server/pipelines/lesson/v2-pipeline';
import { retrievalDefaults } from '../src/server/retrieval/retrieval-snapshot';

type BenchmarkTrack = 'ai' | 'backend' | 'product' | 'data_ops';

interface BenchmarkTopic {
  readonly id: string;
  readonly track: BenchmarkTrack;
  readonly roleId: string;
  readonly roleName: string;
  readonly expectedArchetype: RoleArchetype;
  readonly skill: string;
  readonly exercise: string;
  readonly criteria: readonly string[];
}

const THRESHOLDS = {
  p50Ms: 35_000,
  p90Ms: 50_000,
  meanCostUsd: 0.03,
  attempt1ValidPct: 95,
} as const;

const BENCHMARK_TOPICS: readonly BenchmarkTopic[] = [
  // AI (6)
  {
    id: 'ai-01',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 应用工程师',
    expectedArchetype: 'ai_data',
    skill: 'RAG 混合召回与重排排障',
    exercise: '线上 RAG 经常答非所问或拒答，如何按切分、召回、过滤、重排分层排障？',
    criteria: ['区分检索侧与生成侧指标', '解释 BM25 + 向量混合召回与 Rerank 作用'],
  },
  {
    id: 'ai-02',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 应用工程师',
    expectedArchetype: 'ai_data',
    skill: 'Agent 上下文压缩与工具预算权衡',
    exercise: '多轮工具调用 Agent 单次费用飙升且超时，如何设计上下文压缩与硬性熔断？',
    criteria: ['算清多轮工具输出的上下文膨胀', '明确代码层步数上限与收口策略'],
  },
  {
    id: 'ai-03',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 应用工程师',
    expectedArchetype: 'ai_data',
    skill: 'LLM 推理 TTFT / KV-Cache 与成本权衡',
    exercise: '高并发 AI 助手首字超 3 秒且账单超标，如何结合前缀缓存与大小模型路由优化？',
    criteria: ['区分 Prefill/TTFT 与 Decode/TPOT 瓶颈', '说明稳定前缀提升 Prefix Cache 命中率'],
  },
  {
    id: 'ai-04',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 应用工程师',
    expectedArchetype: 'ai_data',
    skill: 'Agent / MCP 工程与沙箱隔离',
    exercise: '多租户 Agent 通过 MCP 接入代码与数据库工具，如何设计沙箱和最小权限？',
    criteria: ['区分 MCP 协议层与沙箱隔离层', '给出短期最小权限令牌与超时熔断'],
  },
  {
    id: 'ai-05',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 算法与应用工程师',
    expectedArchetype: 'ai_data',
    skill: '后训练选型：Prompt / RAG / SFT / DPO / GRPO',
    exercise: '业务效果不达标时，如何判断该用 RAG、SFT 还是 DPO/GRPO？',
    criteria: ['区分知识注入与行为对齐边界', '说明 GRPO 依赖可验证奖励信号'],
  },
  {
    id: 'ai-06',
    track: 'ai',
    roleId: 'ai_app',
    roleName: 'AI 应用工程师',
    expectedArchetype: 'ai_data',
    skill: '提示注入与工具权限护栏',
    exercise: '外部网页触发间接提示注入诱导 Agent 外发数据，如何从代码层阻断？',
    criteria: ['区分直接注入与间接注入', '落到代码层权限白名单与高危操作人工确认'],
  },

  // Backend (6)
  {
    id: 'be-01',
    track: 'backend',
    roleId: 'backend',
    roleName: '后端开发工程师',
    expectedArchetype: 'engineering',
    skill: '缓存与数据库一致性并发竞态',
    exercise: '高并发下先删缓存还是先更新数据库？写出并发脏写时序与兜底方案。',
    criteria: ['精确推演读写交错时序', '给出 TTL 与 Binlog 异步补偿兜底'],
  },
  {
    id: 'be-02',
    track: 'backend',
    roleId: 'backend',
    roleName: '后端开发工程师',
    expectedArchetype: 'engineering',
    skill: 'MySQL InnoDB 间隙锁与事务隔离',
    exercise: 'RR 级别下两个事务先 FOR UPDATE 不存在行再 INSERT 为何死锁？怎么改？',
    criteria: ['解释 Gap Lock 兼容但阻塞插入意向锁', '给出直接 INSERT 唯一键或 RC 方案'],
  },
  {
    id: 'be-03',
    track: 'backend',
    roleId: 'backend',
    roleName: '后端开发工程师',
    expectedArchetype: 'engineering',
    skill: '写接口幂等与下游超时兜底',
    exercise: '支付/发券写接口遭遇客户端重试和下游读超时，如何防重复扣款且不悬挂？',
    criteria: ['明确幂等键唯一索引与参数指纹校验', '超时按处理中走异步查单与对账'],
  },
  {
    id: 'be-04',
    track: 'backend',
    roleId: 'backend',
    roleName: '后端开发工程师',
    expectedArchetype: 'engineering',
    skill: 'MySQL InnoDB 索引与 Redo / Undo / Binlog 两阶段提交',
    exercise: '更新一行数据时三大日志如何配合？prepare 后断电如何恢复？',
    criteria: ['区分三种日志职责与层级', '讲清两阶段提交崩溃恢复判定规则'],
  },
  {
    id: 'be-05',
    track: 'backend',
    roleId: 'backend',
    roleName: 'Java 后端开发工程师',
    expectedArchetype: 'engineering',
    skill: 'Java JVM / JMM 与线程池调优',
    exercise: '下游变慢导致线程池队列积压和堆内存飙升，如何止损并重设线程池参数？',
    criteria: ['说明有界队列与业务隔离原则', '区分 volatile 可见性与复合操作原子性'],
  },
  {
    id: 'be-06',
    track: 'backend',
    roleId: 'backend',
    roleName: 'Go 后端开发工程师',
    expectedArchetype: 'engineering',
    skill: 'Go GMP 调度与 Channel 协程泄漏治理',
    exercise: '上游请求超时返回后下游 Goroutine 阻塞在无缓冲 Channel 上，如何定位和根治？',
    criteria: ['说明 GMP 队列与工作窃取机制', '结合 context 取消与缓冲 Channel 防泄漏'],
  },

  // Product (4)
  {
    id: 'pm-01',
    track: 'product',
    roleId: 'open',
    roleName: '资深产品经理',
    expectedArchetype: 'product_ops',
    skill: '核心转化漏斗异常下跌归因',
    exercise: '核心交易漏斗转化率单日跌 18%，如何在 2 小时内区分假跌、结构稀释与线上故障？',
    criteria: ['先验埋点与服务端实收对账', '按单跳断点与端/渠道/版本多维切片'],
  },
  {
    id: 'pm-02',
    track: 'product',
    roleId: 'open',
    roleName: '策略产品经理',
    expectedArchetype: 'product_ops',
    skill: '北极星指标与反作弊护栏设计',
    exercise: '如何为社区或交易产品选择北极星指标，并配套防止刷量异化的护栏指标？',
    criteria: ['同时体现用户价值与商业可持续性', '设计反向体验与质量护栏指标'],
  },
  {
    id: 'pm-03',
    track: 'product',
    roleId: 'open',
    roleName: '商业化产品经理',
    expectedArchetype: 'product_ops',
    skill: '广告变现密度与用户体验留存权衡',
    exercise: '提升信息流广告加载率短期拉升 eCPM，但次日留存下滑，如何定最优密度边界？',
    criteria: ['建立长期 LTV 与短期营收的权衡口径', '用分组实验和频控护栏控制负向体验'],
  },
  {
    id: 'pm-04',
    track: 'product',
    roleId: 'open',
    roleName: '交互与产品设计负责人',
    expectedArchetype: 'design_general',
    skill: '复杂工作流信息架构与多角色协同取舍',
    exercise: '跨团队需求冲突、排期紧张时，如何基于用户痛点证据与交付里程碑做范围裁剪？',
    criteria: ['以用户任务证据驱动优先级排序', '明确 MVP 验收标准与风险回滚预案'],
  },

  // Data & Ops (4)
  {
    id: 'do-01',
    track: 'data_ops',
    roleId: 'open',
    roleName: '增长运营负责人',
    expectedArchetype: 'product_ops',
    skill: '拉新补贴频次与留存 / ROI 权衡',
    exercise: '高频无门槛补贴停发后留存暴跌，如何重构分层补贴与 Holdout 增量评估？',
    criteria: ['按增量毛利 ROI 而非名义 GMV ROI 核算', '通过阶梯复购与 Uplift 分层控羊毛党'],
  },
  {
    id: 'do-02',
    track: 'data_ops',
    roleId: 'open',
    roleName: '数据科学家',
    expectedArchetype: 'ai_data',
    skill: 'A/B 实验样本比例失衡（SRM）与辛普森悖论',
    exercise: '实验 50/50 分流跑出 47/53 但主指标显著提升 3%，为什么不能直接推全？',
    criteria: ['指出 SRM 破坏随机对照前提', '解释子群权重失衡导致的辛普森悖论'],
  },
  {
    id: 'do-03',
    track: 'data_ops',
    roleId: 'open',
    roleName: '商业数据分析师',
    expectedArchetype: 'ai_data',
    skill: '用户留存队列（Cohort）分析与归因口径对齐',
    exercise: '不同渠道新客 30 日留存差异巨大，如何设计队列口径避免混入自然复购干扰？',
    criteria: ['统一注册/首单队列口径与窗口边界', '区分留存率提升来自渠道质量还是产品改动'],
  },
  {
    id: 'do-04',
    track: 'data_ops',
    roleId: 'open',
    roleName: '增长与活动运营经理',
    expectedArchetype: 'product_ops',
    skill: '大促活动流量承接与触达频控权衡',
    exercise: '大促期间加大 Push 触达带来短期打开率上升但退订率飙升，如何定频控策略？',
    criteria: ['量化边际唤醒收益与疲劳退订损耗', '按活跃分层设置差异化触达上限与退订护栏'],
  },
];

interface TopicRunResult {
  readonly topic: BenchmarkTopic;
  readonly roleArchetype: RoleArchetype;
  readonly latencyMs: number;
  readonly costUsd: number;
  readonly attempt1Valid: boolean;
  readonly diagramKind: string;
  readonly sanityOutcome: SanityOutcome;
  readonly error?: string;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function buildPreparedInput(topic: BenchmarkTopic): NonNullable<ReturnType<typeof prepareLesson>> {
  const skillId = `bench.${topic.id}`;
  return {
    skillId,
    retrieval: {
      ...retrievalDefaults,
      roleId: topic.roleId,
      query: topic.skill,
      skillIds: [skillId],
      hits: [
        {
          passageId: `card.${topic.roleId}.bench#p1`,
          cardId: `card.${topic.roleId}.bench`,
          cardVersion: '1',
          title: topic.skill,
          text: `${topic.exercise} 核心评价标准：${topic.criteria.join('；')}。`,
          sourceTitle: 'PrepLoop Benchmark Corpus',
          sourceUrl: 'https://preploop.local/benchmark',
          sourceVersion: '2026',
          score: 1,
        },
      ],
    },
    materials: {
      role: topic.roleName,
      skill: topic.skill,
      exercise: topic.exercise,
      criteria: [...topic.criteria],
      requirements: [],
      passages: [
        {
          number: 1,
          title: topic.skill,
          text: `${topic.exercise} 核心评价标准：${topic.criteria.join('；')}。`,
        },
      ],
      feedback: null,
    },
  };
}

function parseCliArgs(argv: readonly string[]): { live: boolean; format: LessonV2Format } {
  const live = argv.includes('--live');
  const formatArg = argv.find((arg) => arg.startsWith('--format='));
  const rawFormat = formatArg?.slice('--format='.length);
  const format: LessonV2Format = rawFormat === 'drill_card' ? 'drill_card' : 'interactive';
  return { live, format };
}

async function main() {
  loadEnvConfig(process.cwd());
  const { live, format } = parseCliArgs(process.argv.slice(2));
  const env = getEnv();

  if (live && !env.DEEPSEEK_API_KEY?.trim()) {
    console.error('Error: --live requires DEEPSEEK_API_KEY in environment (.env.local).');
    process.exitCode = 1;
    return;
  }

  const transport = live
    ? new DeepSeekTransport({
        apiKey: env.DEEPSEEK_API_KEY,
        baseURL: env.DEEPSEEK_BASE_URL,
      })
    : new FakeLLM();
  const model = live ? env.DEEPSEEK_MODEL : 'fake';
  const adapter = createModelAdapter(transport, model);

  console.info(
    `PrepLoop v2.0 Lesson Go/No-Go Benchmark (${BENCHMARK_TOPICS.length} topics | mode=${live ? 'live' : 'offline-fake'} | model=${model} | format=${format})`,
  );
  console.info('='.repeat(96));

  const results: TopicRunResult[] = [];

  for (const topic of BENCHMARK_TOPICS) {
    let topicCostUsd = 0;
    let composeAttempt = 0;
    const startedAt = performance.now();

    try {
      const result = await runV2LessonPipeline(
        buildPreparedInput(topic),
        {
          evalRunId: randomUUID(),
          recordCall: (row) => {
            if (typeof row.costUsd === 'number' && Number.isFinite(row.costUsd)) {
              topicCostUsd += row.costUsd;
            }
            if (row.purpose === 'lesson.compose' && row.status === 'succeeded') {
              composeAttempt = row.attempt;
            }
          },
        },
        {
          format,
          generate: adapter.generateStructured,
        },
      );
      const latencyMs = Math.round(performance.now() - startedAt);
      const diagramKind =
        result.content.steps.find((step) => step.diagram)?.diagram?.kind ?? 'none';
      const hasRequiredDiagram = format === 'drill_card' || diagramKind !== 'none';
      const attempt1Valid =
        (composeAttempt === 1 || result.call.attempt === 1) && hasRequiredDiagram;

      results.push({
        topic,
        roleArchetype: result.roleArchetype,
        latencyMs,
        costUsd: topicCostUsd,
        attempt1Valid,
        diagramKind,
        sanityOutcome: result.sanityOutcome,
      });

      console.info(
        `[${topic.id}] ${topic.track.padEnd(8)} | ${result.roleArchetype.padEnd(14)} | ${String(latencyMs).padStart(6)} ms | $${topicCostUsd.toFixed(5)} | a1=${attempt1Valid ? 'PASS' : 'FAIL'} | sim=${diagramKind.padEnd(14)} | sanity=${result.sanityOutcome}`,
      );
    } catch (error) {
      const latencyMs = Math.round(performance.now() - startedAt);
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        topic,
        roleArchetype: topic.expectedArchetype,
        latencyMs,
        costUsd: topicCostUsd,
        attempt1Valid: false,
        diagramKind: 'error',
        sanityOutcome: 'fallback',
        error: message,
      });
      console.error(`[${topic.id}] FAILED (${latencyMs} ms): ${message}`);
    }
  }

  const latencies = results.map((r) => r.latencyMs);
  const p50Ms = percentile(latencies, 50);
  const p90Ms = percentile(latencies, 90);
  const meanCostUsd = results.reduce((sum, r) => sum + r.costUsd, 0) / results.length;
  const attempt1PassCount = results.filter((r) => r.attempt1Valid).length;
  const attempt1ValidPct = (attempt1PassCount / results.length) * 100;
  const failedCount = results.filter((r) => r.error).length;

  console.info('='.repeat(96));
  console.info('Track Breakdown:');
  for (const track of ['ai', 'backend', 'product', 'data_ops'] as const) {
    const group = results.filter((r) => r.topic.track === track);
    const valid = group.filter((r) => r.attempt1Valid).length;
    const gP50 = percentile(
      group.map((r) => r.latencyMs),
      50,
    );
    const gCost = group.reduce((sum, r) => sum + r.costUsd, 0) / group.length;
    console.info(
      `  - ${track.padEnd(9)} (${group.length} topics): Attempt-1 valid=${valid}/${group.length} (${((valid / group.length) * 100).toFixed(1)}%) | P50=${(gP50 / 1000).toFixed(2)}s | meanCost=$${gCost.toFixed(5)}`,
    );
  }

  console.info('RoleArchetype Breakdown:');
  for (const archetype of ['ai_data', 'engineering', 'product_ops', 'design_general'] as const) {
    const group = results.filter((r) => r.roleArchetype === archetype);
    if (group.length === 0) continue;
    const valid = group.filter((r) => r.attempt1Valid).length;
    console.info(
      `  - ${archetype.padEnd(14)} (${group.length} topics): Attempt-1 valid=${valid}/${group.length} (${((valid / group.length) * 100).toFixed(1)}%)`,
    );
  }

  const checks = {
    p50: p50Ms <= THRESHOLDS.p50Ms,
    p90: p90Ms <= THRESHOLDS.p90Ms,
    cost: meanCostUsd <= THRESHOLDS.meanCostUsd,
    attempt1: attempt1ValidPct >= THRESHOLDS.attempt1ValidPct && failedCount === 0,
  };
  const isGo = checks.p50 && checks.p90 && checks.cost && checks.attempt1;

  console.info('-'.repeat(96));
  console.info(
    `Summary: P50=${(p50Ms / 1000).toFixed(2)}s (<=35s: ${checks.p50 ? 'OK' : 'FAIL'}) | P90=${(p90Ms / 1000).toFixed(2)}s (<=50s: ${checks.p90 ? 'OK' : 'FAIL'}) | MeanCost=$${meanCostUsd.toFixed(5)} (<=$0.03: ${checks.cost ? 'OK' : 'FAIL'}) | Attempt-1 Valid=${attempt1ValidPct.toFixed(1)}% (>=95%: ${checks.attempt1 ? 'OK' : 'FAIL'})`,
  );
  console.info(
    `VERDICT: ${isGo ? 'GO (interactive) — All v2.0 latency, cost, and Attempt-1 simulator thresholds passed.' : 'NO-GO (drill_card) — Threshold missed; recommend LESSON_FORMAT=drill_card fallback.'}`,
  );

  if (!isGo) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Benchmark failed');
  process.exitCode = 1;
});
