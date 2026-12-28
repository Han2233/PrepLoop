import { z } from 'zod';

export const roleArchetypeSchema = z.enum([
  'engineering',
  'ai_data',
  'product_ops',
  'design_general',
]);
export type RoleArchetype = z.infer<typeof roleArchetypeSchema>;

export const scratchpadModeSchema = z.enum(['code_sql', 'prd_metrics', 'arch_flow']);
export type ScratchpadMode = z.infer<typeof scratchpadModeSchema>;

export const roleArchetypeInputSchema = z.object({
  roleId: z.string().nullish(),
  family: z.string().nullish(),
  title: z.string().nullish(),
  goal: z.string().nullish(),
});
export type RoleArchetypeInput = z.input<typeof roleArchetypeInputSchema>;

export interface ArchetypeProfile {
  readonly archetype: RoleArchetype;
  readonly label: string;
  readonly description: string;
  readonly defaultScratchpadMode: ScratchpadMode;
  readonly allowedScratchpadModes: readonly [ScratchpadMode, ...ScratchpadMode[]];
  readonly pressureFocusHints: readonly string[];
}

const exactKeyMap: Readonly<Record<string, RoleArchetype>> = {
  // engineering
  engineering: 'engineering',
  backend: 'engineering',
  back_end: 'engineering',
  software: 'engineering',
  software_engineering: 'engineering',
  frontend: 'engineering',
  front_end: 'engineering',
  fullstack: 'engineering',
  full_stack: 'engineering',
  mobile: 'engineering',
  ios: 'engineering',
  android: 'engineering',
  client: 'engineering',
  sre: 'engineering',
  devops: 'engineering',
  test: 'engineering',
  qa: 'engineering',
  sdet: 'engineering',
  platform: 'engineering',
  infra: 'engineering',
  infrastructure: 'engineering',
  gamedev: 'engineering',
  game_dev: 'engineering',
  security: 'engineering',
  embedded: 'engineering',

  // ai_data
  ai_data: 'ai_data',
  ai_app: 'ai_data',
  ai: 'ai_data',
  algorithm: 'ai_data',
  ml: 'ai_data',
  machine_learning: 'ai_data',
  llm: 'ai_data',
  nlp: 'ai_data',
  cv: 'ai_data',
  data: 'ai_data',
  analytics: 'ai_data',
  data_science: 'ai_data',
  data_engineering: 'ai_data',
  data_analyst: 'ai_data',
  bi: 'ai_data',
  ds: 'ai_data',

  // product_ops
  product_ops: 'product_ops',
  product: 'product_ops',
  product_management: 'product_ops',
  operations: 'product_ops',
  ops: 'product_ops',
  growth: 'product_ops',
  ads: 'product_ops',
  advertising: 'product_ops',
  payments: 'product_ops',
  payment: 'product_ops',
  commercial: 'product_ops',
  monetization: 'product_ops',
  ecommerce: 'product_ops',
  e_commerce: 'product_ops',
  content: 'product_ops',
  marketing: 'product_ops',
  community: 'product_ops',

  // design_general
  design_general: 'design_general',
  design: 'design_general',
  ux: 'design_general',
  ui: 'design_general',
  pm: 'design_general',
  pmo: 'design_general',
  project_management: 'design_general',
  program_management: 'design_general',
  support: 'design_general',
  cloudsales: 'design_general',
  internet: 'design_general',
  general: 'design_general',
  other: 'design_general',
};

interface TermRule {
  readonly archetype: RoleArchetype;
  readonly terms: readonly string[];
}

// Tier 1 matches explicit role titles first so compound titles like
// "AI 产品经理" or "Product Designer" route by primary role rather than domain modifiers.
const tier1Rules: readonly TermRule[] = [
  {
    archetype: 'design_general',
    terms: [
      '设计师',
      '交互设计',
      '视觉设计',
      'ui设计',
      'ux设计',
      '产品设计',
      '用户体验',
      '用户研究',
      '用研',
      '工业设计',
      '平面设计',
      '动效设计',
      '项目经理',
      '项目管理',
      '技术项目经理',
      'designer',
      'user researcher',
      'ux research',
      'project manager',
      'program manager',
      'delivery manager',
      'scrum master',
      'pmo',
      'tpm',
      'pm',
    ],
  },
  {
    archetype: 'product_ops',
    terms: [
      '产品经理',
      '产品负责人',
      '产品策划',
      '产品助理',
      '产品总监',
      '产品实习',
      '产品专家',
      '产品运营',
      '增长产品',
      '策略产品',
      '商业化产品',
      '广告产品',
      '支付产品',
      '电商运营',
      '商家运营',
      '用户增长',
      '增长运营',
      '内容运营',
      '社区运营',
      '活动运营',
      '活动策划',
      '支付运营',
      '广告投放',
      '广告优化',
      '平台治理',
      '运营',
      '市场营销',
      'product manager',
      'product owner',
      'product management',
      'product ops',
      'product operations',
      'product strategist',
      'growth manager',
      'growth strategist',
      'growth ops',
      'campaign manager',
      'community manager',
      'content strategist',
      'marketplace manager',
      'marketing',
      'operations',
      'ads optimization',
      'payment ops',
    ],
  },
  {
    archetype: 'ai_data',
    terms: [
      'ai应用',
      'ai 应用',
      'ai工程',
      'ai研发',
      'ai开发',
      '大模型',
      '智能体',
      '算法',
      '机器学习',
      '深度学习',
      '自然语言',
      '计算机视觉',
      '数据科学',
      '数据分析',
      '数据开发',
      '数据工程',
      '数仓',
      '商业分析',
      '业务分析',
      '数据挖掘',
      '多模态',
      'ai application',
      'ai engineer',
      'agent engineer',
      'llm engineer',
      'ml engineer',
      'machine learning',
      'deep learning',
      'data scientist',
      'data science',
      'data analyst',
      'data engineer',
      'analytics engineer',
      'business intelligence',
      'algorithm',
      'nlp',
      'computer vision',
      'mlops',
      'applied scientist',
      'research scientist',
      'prompt engineer',
    ],
  },
  {
    archetype: 'engineering',
    terms: [
      '后端',
      '服务端',
      '前端',
      '移动端',
      '客户端',
      '全栈',
      '测试开发',
      '软件测试',
      '测试工程师',
      '测开',
      '质量保障',
      '运维',
      '基础架构',
      '平台工程',
      '云原生',
      '安全工程',
      '安全研发',
      '嵌入式',
      '游戏开发',
      '游戏服务端',
      '游戏客户端',
      '软件工程',
      '软件开发',
      '软件研发',
      '研发工程师',
      '开发工程师',
      '架构师',
      '安卓',
      'backend',
      'back-end',
      'frontend',
      'front-end',
      'full-stack',
      'fullstack',
      'software engineer',
      'software developer',
      'web engineer',
      'mobile engineer',
      'mobile developer',
      'ios engineer',
      'ios developer',
      'android engineer',
      'android developer',
      'sre',
      'devops',
      'qa',
      'sdet',
      'test engineer',
      'platform engineer',
      'infrastructure engineer',
      'security engineer',
      'gamedev',
      'game dev',
      'game developer',
      'game server',
      'game client',
      'embedded engineer',
      'systems engineer',
      'payments engineer',
      'engineer',
      'developer',
    ],
  },
];

// Tier 2 matches domain/topic terms when only a goal or broad description is supplied.
const tier2Rules: readonly TermRule[] = [
  {
    archetype: 'ai_data',
    terms: [
      'ai',
      'rag',
      'llm',
      'ml',
      'bi',
      'data',
      'analytics',
      '模型评估',
      '向量检索',
      '知识库',
      '统计口径',
      '漏斗分析',
      '实验分析',
      '仪表盘',
    ],
  },
  {
    archetype: 'product_ops',
    terms: [
      'product',
      'growth',
      'ads',
      'advertising',
      'payments',
      'commercial',
      'monetization',
      'ecommerce',
      'e-commerce',
      '商业化',
      '转化率',
      '留存',
      'roi',
      'dau',
      '用户调研',
      '需求优先级',
      '优惠券',
      '投放',
      '支付路由',
      '产品',
    ],
  },
  {
    archetype: 'engineering',
    terms: [
      'ios',
      'android',
      'mobile',
      'kubernetes',
      'docker',
      'microservice',
      'distributed',
      'database',
      'mysql',
      'redis',
      'kafka',
      'api',
      '微服务',
      '分布式',
      '数据库',
      '缓存',
      '高并发',
      '浏览器渲染',
      '首屏性能',
      '自动化测试',
      '值班告警',
      '帧率',
      '开发',
      '研发',
    ],
  },
  {
    archetype: 'design_general',
    terms: [
      'design',
      'ux',
      'ui',
      'wireframe',
      'figma',
      '原型',
      '设计系统',
      '可用性测试',
      '客服',
      '客户成功',
      '售前',
      '解决方案',
    ],
  },
];

const profiles: Readonly<Record<RoleArchetype, ArchetypeProfile>> = {
  engineering: {
    archetype: 'engineering',
    label: '工程研发',
    description: '后端、前端、客户端、运维、测试与游戏开发等工程技术岗位',
    defaultScratchpadMode: 'code_sql',
    allowedScratchpadModes: ['code_sql', 'arch_flow'],
    pressureFocusHints: [
      '高并发与 QPS 峰值下的瓶颈定位、限流与降级策略',
      '数据一致性、幂等性与故障回滚边界',
      '延迟、吞吐、复杂度与工程可维护性的权衡',
    ],
  },
  ai_data: {
    archetype: 'ai_data',
    label: 'AI 与数据',
    description: 'AI 应用、大模型、算法、数据科学与数据分析等岗位',
    defaultScratchpadMode: 'code_sql',
    allowedScratchpadModes: ['code_sql', 'prd_metrics', 'arch_flow'],
    pressureFocusHints: [
      '离线评测指标与线上业务效果的归因与对齐',
      '推理延迟、Token / 算力成本与效果上限的权衡',
      '数据口径一致性、样本偏差、长尾 Bad Case 与拒答兜底',
    ],
  },
  product_ops: {
    archetype: 'product_ops',
    label: '产品与运营',
    description: '产品管理、用户增长、商业化、广告、支付与电商运营等岗位',
    defaultScratchpadMode: 'prd_metrics',
    allowedScratchpadModes: ['prd_metrics', 'arch_flow'],
    pressureFocusHints: [
      '核心指标拆解（DAU / 留存 / 转化漏斗）与异常波动归因',
      '投入产出比（ROI）、资源优先级与跨团队排期取舍',
      '实验设计（A/B Test）、负向指标监控与灰度回滚边界',
    ],
  },
  design_general: {
    archetype: 'design_general',
    label: '设计与综合职能',
    description: '交互/视觉设计、用户研究、项目管理及其他通用互联网岗位',
    defaultScratchpadMode: 'arch_flow',
    allowedScratchpadModes: ['arch_flow', 'prd_metrics'],
    pressureFocusHints: [
      '目标约束、用户痛点证据与方案取舍依据',
      '跨角色协同对齐、关键里程碑风险与变更应对',
      '验收标准、边界状态处理与交付后的复盘度量',
    ],
  },
};

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function normalizeKey(value: string): string {
  return normalizeText(value)
    .replace(/[\s-]+/gu, '_')
    .replace(/^_+|_+$/gu, '');
}

const asciiTerm = /^[a-z0-9 .+-]+$/u;
const regexCache = new Map<string, RegExp>();

function matchesTerm(text: string, term: string): boolean {
  if (!asciiTerm.test(term)) return text.includes(term);
  let pattern = regexCache.get(term);
  if (!pattern) {
    const escaped = term
      .replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
      .split(/ +/u)
      .join('[\\s_-]+');
    pattern = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'u');
    regexCache.set(term, pattern);
  }
  return pattern.test(text);
}

function matchExactKey(raw?: string | null): RoleArchetype | undefined {
  if (!raw) return undefined;
  const key = normalizeKey(raw);
  return key ? exactKeyMap[key] : undefined;
}

function classifyText(raw?: string | null): RoleArchetype | undefined {
  if (!raw) return undefined;
  const text = normalizeText(raw);
  if (!text) return undefined;
  for (const rule of tier1Rules) {
    if (rule.terms.some((term) => matchesTerm(text, term))) return rule.archetype;
  }
  for (const rule of tier2Rules) {
    if (rule.terms.some((term) => matchesTerm(text, term))) return rule.archetype;
  }
  return undefined;
}

/**
 * Deterministically maps any internet role signal (roleId, family, title, or goal)
 * to one of the four general PrepLoop v2.0 archetypes.
 */
export function classifyRoleArchetype(input: RoleArchetypeInput = {}): RoleArchetype {
  return (
    matchExactKey(input.roleId) ??
    matchExactKey(input.family) ??
    classifyText(input.title) ??
    classifyText(input.goal) ??
    'design_general'
  );
}

/**
 * Returns the static studio profile (Chinese label, scratchpad modes, and grilling focus hints)
 * for a given archetype.
 */
export function archetypeProfile(archetype: RoleArchetype): ArchetypeProfile {
  return profiles[archetype];
}
