import { documentKinds } from '../../../lib/project-documents';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { tokenize } from '../../retrieval/search-knowledge-cards';
import { plannerPrompt } from './prompts';
import { plannerSchema, type PlannerDraft, type PlannerMaterials } from './schema';

/** Deterministic local preview. Scripted test replies take precedence in FakeLLM. */
function offlineChecklist({ documents, skills }: PlannerMaterials): PlannerDraft {
  const passages = documentKinds.flatMap((source) =>
    (documents[source].match(/[^。！？；\n]{1,225}[。！？；]?/gu) ?? []).map((str) => {
      // The schema and stored offsets count UTF-16 code units, including emoji pairs.
      const quote = str
        .trim()
        .slice(0, 240)
        .replace(/[\uD800-\uDBFF]$/u, '');
      return { source, quote, tokens: new Set(tokenize(quote)) };
    }),
  );
  const candidates = skills.map(({ skillId, title }) => {
    const terms = new Set(tokenize(title).filter((term) => term.length > 1));
    const matches = passages
      .map(({ source, quote, tokens }) => ({
        source,
        quote,
        score: [...terms].filter((term) => tokens.has(term)).length,
      }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score);
    const evidence = documentKinds.flatMap((source) => {
      const hit = matches.find((match) => match.source === source);
      return hit ? [{ source, quote: hit.quote }] : [];
    });
    const inJob = evidence.some((entry) => entry.source === 'job_description');
    const reason = inJob
      ? '岗位描述提到了相关要求。准备一个具体场景，说明「' + title + '」的做法和取舍。'
      : '简历提供了相关项目线索。选一项亲自做过的工作，练习说明「' + title + '」的实现与验证方法。';
    return {
      score: (matches[0]?.score ?? 0) + (inJob ? 1 : 0),
      item: {
        skillId,
        priority: inJob ? ('high' as const) : ('medium' as const),
        reason,
        evidence,
      },
    };
  });
  return {
    items: candidates
      .filter(({ item }) => item.evidence.length)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ item }) => item),
  };
}

export function planPreparation(
  materials: PlannerMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  return generate({
    purpose: 'planner.prepare',
    prompt: plannerPrompt,
    schema: plannerSchema(materials),
    example: { items: [] },
    offlineOutput: () => offlineChecklist(materials),
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
}
