import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lessonSchema, type Lesson } from '../../lib/lesson';
import type { RoleArchetype } from '../../lib/role-archetype';

export type CoreSimulatorKind = 'pipeline_probe' | 'budget_sim' | 'interleaving' | 'sequence';

interface CoreLessonSpec {
  readonly slug: string;
  readonly fileName: string;
  readonly roleArchetype: RoleArchetype;
  readonly simulatorKind: CoreSimulatorKind;
  readonly skillIds: readonly string[];
  readonly keywords: readonly string[];
}

export interface CoreLessonEntry extends CoreLessonSpec {
  readonly lesson: Lesson;
}

export interface MatchCoreLessonInput {
  readonly topic: string;
  readonly skillId?: string | null;
  readonly roleArchetype?: RoleArchetype | null;
}

const coreLessonSpecs: readonly CoreLessonSpec[] = [
  {
    slug: 'ai-rag-pipeline-probe',
    fileName: 'ai-rag-pipeline-probe.json',
    roleArchetype: 'ai_data',
    simulatorKind: 'pipeline_probe',
    skillIds: [
      'core.ai.rag-pipeline-probe',
      'open.ai.retrieval-stages',
      'open.ai.reranking',
      'ai.retrieval-stages',
      'ai.reranking',
    ],
    keywords: [
      'rag',
      '混合召回',
      '重排',
      'rerank',
      'bm25',
      '检索增强',
      '向量检索',
      '召回排障',
      '召回与重排',
    ],
  },
  {
    slug: 'ai-agent-context-budget',
    fileName: 'ai-agent-context-budget.json',
    roleArchetype: 'ai_data',
    simulatorKind: 'budget_sim',
    skillIds: [
      'core.ai.agent-context-budget',
      'open.ai.agent-budget',
      'open.ai.context-budget',
      'ai.agent-budget',
      'ai.context-budget',
    ],
    keywords: [
      'agent',
      '上下文压缩',
      '工具预算',
      '多轮工具',
      '上下文取舍',
      '停止条件',
      '工具调用预算',
    ],
  },
  {
    slug: 'ai-inference-kv-budget',
    fileName: 'ai-inference-kv-budget.json',
    roleArchetype: 'ai_data',
    simulatorKind: 'budget_sim',
    skillIds: [
      'core.ai.inference-kv-budget',
      'open.ai.inference-kv-economics',
      'open.ai.prompt-prefix-caching',
      'open.ai.model-selection',
      'ai.inference-kv-economics',
      'ai.prompt-prefix-caching',
    ],
    keywords: [
      'ttft',
      'kv-cache',
      'kv cache',
      '推理成本',
      '前缀缓存',
      'prefill',
      'decode',
      '推理经济性',
      '模型路由',
    ],
  },
  {
    slug: 'be-cache-interleaving',
    fileName: 'be-cache-interleaving.json',
    roleArchetype: 'engineering',
    simulatorKind: 'interleaving',
    skillIds: ['core.be.cache-interleaving', 'open.software.cache-aside', 'software.cache-aside'],
    keywords: [
      '旁路缓存',
      'cache-aside',
      'cache aside',
      '缓存一致性',
      '缓存与数据库',
      '双写一致',
      '陈旧值',
      '延迟双删',
    ],
  },
  {
    slug: 'be-mysql-lock-interleaving',
    fileName: 'be-mysql-lock-interleaving.json',
    roleArchetype: 'engineering',
    simulatorKind: 'interleaving',
    skillIds: [
      'core.be.mysql-lock-interleaving',
      'open.software.transaction-boundary',
      'software.transaction-boundary',
    ],
    keywords: [
      '间隙锁',
      'gap lock',
      'next-key',
      'innodb',
      '事务隔离',
      '幻读',
      'mvcc',
      'mysql 死锁',
      'mysql死锁',
    ],
  },
  {
    slug: 'be-idempotent-branch-flow',
    fileName: 'be-idempotent-branch-flow.json',
    roleArchetype: 'engineering',
    simulatorKind: 'sequence',
    skillIds: [
      'core.be.idempotent-branch-flow',
      'open.software.request-idempotency',
      'software.request-idempotency',
    ],
    keywords: ['幂等', 'idempotency', '重复请求', '下游超时', '查单补偿', '重复扣款', '防重'],
  },
  {
    slug: 'pm-funnel-pipeline-probe',
    fileName: 'pm-funnel-pipeline-probe.json',
    roleArchetype: 'product_ops',
    simulatorKind: 'pipeline_probe',
    skillIds: [
      'core.pm.funnel-pipeline-probe',
      'open.product.funnel-diagnosis',
      'open.product.core-funnel-attribution',
      'open.data.funnel-change',
      'product.funnel-diagnosis',
      'product.core-funnel-attribution',
      'data.funnel-change',
    ],
    keywords: [
      '转化漏斗',
      '漏斗归因',
      '漏斗异动',
      '转化率下跌',
      '辛普森悖论',
      '渠道稀释',
      '漏斗分析',
    ],
  },
  {
    slug: 'ops-subsidy-roi-budget',
    fileName: 'ops-subsidy-roi-budget.json',
    roleArchetype: 'product_ops',
    simulatorKind: 'budget_sim',
    skillIds: [
      'core.ops.subsidy-roi-budget',
      'open.operations.subsidy-retention-roi',
      'operations.subsidy-retention-roi',
    ],
    keywords: [
      '拉新补贴',
      '补贴频次',
      '留存 roi',
      '补贴 roi',
      '优惠券',
      '羊毛党',
      '增量 roi',
      '商业化补贴',
    ],
  },
];

const coreLessonsDirectory = join(process.cwd(), 'content', 'core-lessons');
let cachedEntries: readonly CoreLessonEntry[] | undefined;

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

const asciiKeyword = /^[a-z0-9 .-]+$/u;
const keywordRegexCache = new Map<string, RegExp>();

function matchesKeyword(normalizedTopic: string, keyword: string): boolean {
  const normalizedKeyword = normalizeText(keyword);
  if (!normalizedKeyword) return false;
  if (!asciiKeyword.test(normalizedKeyword)) {
    return normalizedTopic.includes(normalizedKeyword);
  }
  let regex = keywordRegexCache.get(normalizedKeyword);
  if (!regex) {
    const escaped = normalizedKeyword
      .replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
      .split(/ +/u)
      .join('[\\s_-]+');
    regex = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'u');
    keywordRegexCache.set(normalizedKeyword, regex);
  }
  return regex.test(normalizedTopic);
}

/**
 * Loads and schema-validates all curated v2 core lessons from `content/core-lessons/`.
 */
export async function loadCoreLessons(root?: string): Promise<readonly CoreLessonEntry[]> {
  if (!root && cachedEntries) return cachedEntries;
  const dir = root ?? coreLessonsDirectory;
  const entries = await Promise.all(
    coreLessonSpecs.map(async (spec): Promise<CoreLessonEntry> => {
      const raw = await readFile(join(dir, spec.fileName), 'utf8');
      const lesson = lessonSchema.parse(JSON.parse(raw));
      return { ...spec, lesson };
    }),
  );
  if (!root) cachedEntries = entries;
  return entries;
}

/**
 * Deterministic 0s lookup matching a topic / skillId / roleArchetype to a curated core lesson.
 */
export async function matchCoreLesson(
  input: MatchCoreLessonInput,
  root?: string,
): Promise<CoreLessonEntry | null> {
  const entries = await loadCoreLessons(root);
  const normalizedSkillId = input.skillId ? normalizeText(input.skillId) : '';
  if (normalizedSkillId) {
    const bySkill = entries.find(
      (entry) =>
        normalizeText(entry.lesson.skillId) === normalizedSkillId ||
        entry.skillIds.some((id) => normalizeText(id) === normalizedSkillId),
    );
    if (bySkill) return bySkill;
  }

  const normalizedTopic = normalizeText(input.topic);
  if (!normalizedTopic) return null;

  const exactTitle = entries.find((entry) => normalizeText(entry.lesson.title) === normalizedTopic);
  if (exactTitle) return exactTitle;

  let best: { entry: CoreLessonEntry; score: number } | null = null;
  for (const entry of entries) {
    if (
      input.roleArchetype &&
      input.roleArchetype !== 'design_general' &&
      input.roleArchetype !== entry.roleArchetype
    ) {
      continue;
    }

    let keywordHits = 0;
    for (const kw of entry.keywords) {
      if (matchesKeyword(normalizedTopic, kw)) keywordHits++;
    }
    if (keywordHits === 0) continue;

    const archetypeBonus = input.roleArchetype === entry.roleArchetype ? 2 : 0;
    const score = keywordHits * 10 + archetypeBonus;

    if (
      !best ||
      score > best.score ||
      (score === best.score && entry.slug.localeCompare(best.entry.slug) < 0)
    ) {
      best = { entry, score };
    }
  }

  return best?.entry ?? null;
}
