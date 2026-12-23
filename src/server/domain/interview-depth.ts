import type { ExerciseFormat } from '../../lib/exercise-format';
import { publicCards, type PublicCard } from './public-bank';
import { canAskHandoff, handoffQuestion, publicFamily } from './interview-library';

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
  const family = publicFamily(roleName, jobDescription);
  const text = scope.normalize('NFKC').toLowerCase();
  const families = new Set<string>();
  if (family) families.add(family);
  const specialistBusiness =
    family === 'ads' ||
    family === 'ecommerce' ||
    family === 'payments' ||
    family === 'content' ||
    family === 'growth';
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
export function publicExercises(
  roleName: string,
  section: { title: string; duties: string[]; jdQuote?: string | null },
  prior: readonly { publicCard?: PublicCard; format?: ExerciseFormat; exercise: string }[],
  jobDescription = section.jdQuote ?? '',
  siblings: readonly { title: string; duties: string[] }[] = [],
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
  if (concept) {
    const { card, duty } = concept;
    out.push({
      duty,
      format: 'foundation',
      publicCard: card,
      title: card.title,
      exercise: card.foundation,
      knowledge: card.knowledge,
      criteria: card.criteria,
    });
  }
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
  return out;
}
