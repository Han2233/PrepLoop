import type { ExerciseFormat } from '../../lib/exercise-format';
import { publicCards, type PublicCard } from './public-bank';
import { canAskHandoff, handoffQuestion, publicFamilies, publicFamily } from './interview-library';

export { canAskHandoff };

export function inferFormat(text: string): ExerciseFormat {
  if (
    /(?:写出|写一|手写|手撕|编写|实现一个|实现一个函数|代码补全|给出.*(?:SQL|伪代码)|画出|手推|输出是什么|请实现|用.{0,10}实现)/iu.test(
      text,
    )
  )
    return 'task';
  if (
    /^(?:说说|介绍|解释|请解释|请简述|为什么|什么是)|(?:原理|区别|含义|有什么用|是什么|如何工作|什么关系|如何定义|什么作用|如何理解|怎么理解|如何实现的|如何计算|怎么算)/u.test(
      text,
    )
  )
    return 'foundation';
  return 'scenario';
}

export function incidentalDuty(roleName: string, duty: string) {
  return (
    !canAskHandoff(roleName, duty) &&
    /轮值|值班|交班|交接班|on[- ]?call/iu.test(duty) &&
    !/排查|监控|故障|恢复|分析|设计|优化|建设|开发|研发|策略/u.test(duty)
  );
}

export function inScope(roleName: string, duty: string, exercise: string) {
  return !handoffQuestion.test(exercise) || canAskHandoff(roleName, duty);
}

function keyword(text: string, term: string) {
  const word = term.normalize('NFKC').trim().toLowerCase();
  if (!/^[a-z0-9 .-]+$/u.test(word)) return text.includes(word);
  const pattern = word.replace(/[.]/gu, '\\.').replace(/ +/gu, '[ -]+');
  return new RegExp('(?:^|[^a-z0-9])' + pattern + '(?:$|[^a-z0-9])', 'u').test(text);
}

// The target role gates the pool. A word in a résumé or another role's tool
// must never admit an otherwise unrelated card.
export function matchPublicCards(roleName: string, scope: string, jobDescription = '') {
  const matchedFamilies = publicFamilies(roleName, jobDescription);
  const text = scope.normalize('NFKC').toLowerCase();
  const families = new Set<string>(matchedFamilies);
  const specialistBusiness = matchedFamilies.some(
    (family) =>
      family === 'ads' ||
      family === 'ecommerce' ||
      family === 'payments' ||
      family === 'content' ||
      family === 'growth',
  );
  if (
    specialistBusiness &&
    /运营|主理人|投放专员|投放优化|广告投放|operator|strategist|campaign manager/iu.test(roleName)
  )
    families.add('operations');
  if (specialistBusiness && /产品|product manager|product owner/iu.test(roleName))
    families.add('product');
  return publicCards
    .filter((c) => families.has(c.family))
    .map((card) => ({
      card,
      score: card.terms.reduce(
        (total, t) => total + (keyword(text, t) ? Math.min(t.length, 8) : 0),
        0,
      ),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.card);
}

// A quote in a private question is weaker evidence than a curated JD scope.
// Do not ground a factual review in an isolated short word shared by several subjects.
export function materialReference(roleName: string, question: string) {
  const text = question.normalize('NFKC').toLowerCase();
  const candidates = matchPublicCards(roleName, question).filter((card) => {
    const terms = card.terms.filter((t) => keyword(text, t));
    return terms.length >= 2 || terms.some((t) => t.length >= 3);
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

// A generated question keeps its own wording, rubric and provenance. Its
// reference must be supported locally; the rest of the JD only gates the family.
export function attachPublicEvidence(
  roleName: string,
  duty: string,
  topic: { title: string; exercise: string },
  jobDescription = '',
): PublicCard | undefined {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
  // Distinguish the request from the background in a long case.
  const clauses = normalize(topic.exercise)
    .split(/[。；;，,？！?!\n]/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const asks = clauses.filter((s) =>
    /如何|什么|怎么|哪[一类些个种条项]|为何|为什么|是否|怎样|请|说说|解释|设计|写出|给出|\b(?:what|why|which|how|explain|describe|design)\b/u.test(
      s,
    ),
  );
  const question = asks.length ? asks.join(' ') : (clauses.at(-1) ?? '');
  const title = normalize(topic.title);
  const scope = normalize(duty);
  const candidates = matchPublicCards(roleName, question, jobDescription).filter((card) => {
    const hits = card.terms.filter((term) => keyword(question, term));
    const inTitle = card.terms.some((term) => keyword(title, term));
    if (!inTitle && normalize(card.title) !== title) return false;
    if (hits.some((term) => term.length >= 3)) return true;
    // Short names are often ordinary verbs. Require a second subject signal.
    if (card.terms.some((term) => !hits.includes(term) && keyword(scope + ' ' + title, term)))
      return true;
    const rest = hits.reduce((value, term) => value.replaceAll(term, ' '), normalize(card.title));
    return [...rest.matchAll(/(?=(\p{Script=Han}{2}))/gu)].some((m) => scope.includes(m[1]!));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

export interface DepthExercise {
  duty: string;
  title: string;
  exercise: string;
  criteria: string[];
  knowledge: string;
  format: ExerciseFormat;
  publicCard: PublicCard;
}
function foundationExercise(card: PublicCard, duty: string): DepthExercise {
  return {
    duty,
    format: 'foundation',
    publicCard: card,
    title: card.title,
    exercise: card.foundation,
    knowledge: card.knowledge,
    criteria: card.criteria,
  };
}

// Broad defaults introduce a practice question, not a claimed requirement of the employer.
const roleFoundationDefaults: Partial<Record<string, readonly string[]>> = {
  software: ['software.async-timeout', 'software.request-idempotency'],
  ai: ['ai.failure-regression', 'ai.context-budget'],
  frontend: ['frontend.event-loop', 'frontend.request-abort'],
  data: ['data.sql-grain', 'data.experiment-assignment'],
  product: ['product.success-criteria', 'product.feature-priority'],
  operations: ['operations.conversion-impact', 'operations.audience-segment'],
  sre: ['sre.tail-observability', 'sre.rolling-update'],
  support: ['support.incident-severity'],
  design: ['design.keyboard-focus'],
  test: ['test.flaky-retries'],
  analytics: ['analytics.incremental-window'],
  growth: ['growth.sample-ratio'],
  content: ['content.flag-triage'],
  ads: ['ads.conversion-count'],
  payments: ['payments.notification-order'],
};

// These pairs require both the subject and its use, so a generic mention of a
// metric, permission or failure cannot select an unrelated specialty.
const foundationContexts: Record<string, readonly [RegExp, RegExp]> = {
  'software.transaction-boundary': [
    /数据库|sql|写入|数据状态|持久化|[表行]记录|database/iu,
    /一致性|原子|并发更新|事务|concurrent write|atomic/iu,
  ],
  'software.cache-aside': [/缓存|cache/iu, /读取|写入|更新|失效|一致性|invalidation/iu],
  'ai.retrieval-permission': [
    /知识库|文档|检索|召回|rag|document|retrieval/iu,
    /权限|授权|隔离访问|访问控制|access control|permission/iu,
  ],
  'ai.trace-latency': [
    /大模型|llm|检索|重排|生成链路|生成回答|问答|推理|inference|retrieval/iu,
    /时延|延迟|耗时|响应时间|latency|time to first token/iu,
  ],
  'frontend.render-metrics': [
    /网页|页面|浏览器|前端|web|browser/iu,
    /加载|首屏|交互延迟|渲染性能|lcp|inp/iu,
  ],
  'product.funnel-diagnosis': [
    /流程|路径|步骤|环节|workflow|journey/iu,
    /流失|转化|完成率|drop.?off|conversion/iu,
  ],
  'sre.tail-observability': [
    /监控|告警|观测|monitoring|alert/iu,
    /分位|异常|p99|延迟|可用性|latency/iu,
  ],
};

function requiredClauses(text: string) {
  return text
    .split(/[。；;！？\n]/u)
    .filter(
      (clause) =>
        !/不要求|无需|不涉及|不负责|不接触|不维护|不用|非必需|只需了解|加分项|加分条件|优先考虑|nice to have|not required|no experience with|optional/iu.test(
          clause,
        ),
    );
}

export const roleFoundationTitle = '岗位基础';

export function roleFoundationExercises(
  roleName: string,
  jobDescription: string,
  prior: readonly { publicCard?: PublicCard; title: string; exercise: string }[],
): DepthExercise[] {
  if (!jobDescription.trim()) return [];
  const family = publicFamily(roleName, jobDescription);
  // A shared family can contain very different specialties. Require positive evidence
  // for technology-specific cards and use only defaults curated for the role.
  const affirmative = requiredClauses(jobDescription);
  const byName = matchPublicCards(roleName, affirmative.join(' '), jobDescription);
  const byContext = publicCards.filter((card) => {
    const factors = foundationContexts[card.id];
    return factors && affirmative.some((clause) => factors.every((factor) => factor.test(clause)));
  });
  const fallback = family ? (roleFoundationDefaults[family] ?? []) : [];
  const covered = new Set(
    prior.map(
      (topic) =>
        topic.publicCard?.id ??
        attachPublicEvidence(roleName, topic.title, topic, jobDescription)?.id,
    ),
  );
  const selected = new Map<string, DepthExercise>();
  for (const card of [
    ...byContext,
    ...byName,
    ...fallback.flatMap((id) => publicCards.filter((c) => c.id === id)),
  ]) {
    if (card.family !== family || covered.has(card.id) || selected.has(card.id)) continue;
    if (prior.some((topic) => topic.title === card.title || topic.exercise === card.foundation))
      continue;
    // Two broad basics are sufficient without additional concrete evidence.
    if (
      selected.size === 2 &&
      fallback.includes(card.id) &&
      !byContext.includes(card) &&
      !byName.includes(card)
    )
      continue;
    selected.set(card.id, foundationExercise(card, card.title));
    if (selected.size === 3) break;
  }
  return [...selected.values()];
}

export function publicExercises(
  roleName: string,
  section: { title: string; duties: string[]; jdQuote?: string | null },
  prior: readonly { publicCard?: PublicCard; format?: ExerciseFormat; exercise: string }[],
  jobDescription = section.jdQuote ?? '',
  siblings: readonly { title: string; duties: string[] }[] = [],
  options: { includeTasks?: boolean } = {},
) {
  const out: DepthExercise[] = [];
  const exists = (format: ExerciseFormat, card: PublicCard) =>
    [...prior, ...out].some(
      (t) =>
        (t.publicCard?.id === card.id && t.format === format) ||
        t.exercise === (format === 'task' ? card.task : card.foundation),
    );
  const eligible = section.duties.filter((d) => !incidentalDuty(roleName, d));
  const choices = eligible.flatMap((duty) =>
    matchPublicCards(roleName, duty, jobDescription).map((card) => ({ card, duty })),
  );
  if (eligible.length === 1 && !choices.length) {
    for (const card of matchPublicCards(
      roleName,
      section.title + ' ' + (section.jdQuote ?? ''),
      jobDescription,
    ))
      choices.push({ card, duty: eligible[0]! });
  }
  // Expansion order can change with user actions. A passing mention must
  // not consume the shared exercise before its most relevant section opens.
  const owns = (card: PublicCard) => {
    const relevance = (candidate: { title: string; duties: string[] }) => {
      const text = [candidate.title, ...candidate.duties].join(' ').normalize('NFKC').toLowerCase();
      return card.terms.filter((term) => keyword(text, term)).length;
    };
    const score = relevance(section);
    return siblings.every((other) => relevance(other) <= score);
  };
  const concept = choices
    .filter(({ card }) => owns(card))
    .find(({ card }) => !exists('foundation', card));
  if (concept) out.push(foundationExercise(concept.card, concept.duty));
  if (options.includeTasks) {
    const practical = choices
      .filter(({ card }) => owns(card))
      .find(({ card }) => card.task && !exists('task', card));
    if (practical) {
      const { card, duty } = practical;
      out.push({
        duty,
        format: 'task',
        publicCard: card,
        title: card.title + ' · 动手',
        exercise: card.task!,
        knowledge: card.knowledge,
        criteria: [
          '给出能完成题面要求的具体实现或推演，符合输入输出和题设约束。' + card.criteria[0],
          '核对关键步骤对题中输入是否成立，接受其他等价方案。没有运行记录时只检查可见思路，不断言已通过测试。',
        ],
      });
    }
  }
  return out;
}
