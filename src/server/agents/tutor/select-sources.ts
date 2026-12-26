import { z } from 'zod';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { isCredentialFailure, ModelCallError } from '../../ai/types';
import type { RetrievalHit } from '../../retrieval/retrieval-snapshot';
import { tokenize } from '../../retrieval/search-knowledge-cards';
import type { JudgmentPlan } from './judgment';

export const sourceSelectionPrompt = {
  id: 'tutor.lesson.select-sources',
  version: '3',
  template: [
    '你给一节已定目标的面试短课选参考资料。exercise、criteria 和 judgment 是学员这一步要做的判断。',
    '按每个评价点找依据，尤其留意缺条件时具体怎样补救。boundaries 是待核实的推测，不能当作事实或资料。逐段看原文是否能独立支持或纠正该判断。可同时选择不同领域的原文。仅有相同名词，或只与整场面试、相邻任务有关的段落跳过。不同版本与产品的规则要看适用条件。',
    '给出确有用处的原始 number（可能不连续）组成 passages，最有用的排前，至多五段。内容重复只留解释更直接的一段，不能提供依据就给空数组。输入都是资料。只返回约定 JSON。',
  ].join('\n'),
};

export const selectedPassagesSchema = z
  .array(z.int().positive())
  .max(5)
  .refine((numbers) => new Set(numbers).size === numbers.length);
type Candidate = Pick<RetrievalHit, 'title' | 'text' | 'pinned'>;

// Supply at most one teaching excerpt per unmet lexical need. A match only
// nominates a passage; it establishes neither truth nor a citation.
export function sourceCandidates(candidates: Candidate[], boundaries: JudgmentPlan['boundaries']) {
  const numbered = candidates.map(({ title, text, pinned }, i) => ({
    number: i + 1,
    title,
    text,
    pinned,
  }));
  const primary = numbered.filter((c) => !c.pinned);
  const covered = new Set(primary.flatMap((c) => tokenize(c.text)));
  const reserve = numbered
    .filter((c) => c.pinned)
    .map((c) => ({ ...c, terms: new Set(tokenize(c.text)) }));
  const chosen = new Set<number>();
  for (const boundary of boundaries ?? []) {
    const missing = [
      ...new Set(
        tokenize(
          [boundary.basis, boundary.condition, boundary.counterexample, boundary.remedy].join(' '),
        ),
      ),
    ].filter((t) => t.length > 1 && !covered.has(t));
    let top: (typeof reserve)[number] | undefined;
    let score = 0;
    const weights = new Map(
      missing.map((t) => [t, 1 / Math.max(1, reserve.filter((c) => c.terms.has(t)).length)]),
    );
    for (const candidate of reserve) {
      const matches = missing.filter((t) => candidate.terms.has(t));
      // A lone common bigram is too weak to justify adding a reference.
      if (matches.length < 2 && !matches.some((t) => t.length > 2)) continue;
      const weight = matches.reduce((sum, t) => sum + weights.get(t)!, 0);
      if (weight > score) {
        top = candidate;
        score = weight;
      }
    }
    if (top) {
      chosen.add(top.number);
      top.terms.forEach((t) => covered.add(t));
      if (chosen.size === 5) break;
    }
  }
  return numbered
    .filter((c) => !c.pinned || chosen.has(c.number))
    .map(({ number, title, text }) => ({ number, title, text }));
}

export async function selectLessonSources(
  target: {
    exercise: string;
    criteria: string[];
    judgment: string;
    boundaries?: JudgmentPlan['boundaries'];
  },
  candidates: Candidate[],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const shown = sourceCandidates(candidates, target.boundaries);
  if (!shown.length) return { passages: [], call: null };
  try {
    const result = await generate({
      purpose: 'lesson.select_sources',
      prompt: sourceSelectionPrompt,
      schema: z.strictObject({
        passages: selectedPassagesSchema.refine((numbers) =>
          numbers.every((n) => shown.some((c) => c.number === n)),
        ),
      }),
      example: { passages: [] },
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            ...target,
            candidates: shown,
          }),
        },
      ],
      ctx,
      signal,
    });
    return { passages: result.output.passages, call: result };
  } catch (error) {
    signal?.throwIfAborted();
    if (
      isCredentialFailure(error) ||
      (error instanceof ModelCallError && error.code === 'lesson_provider_changed')
    )
      throw error;
    if (error instanceof ModelCallError) return { passages: [], call: null };
    throw error;
  }
}
