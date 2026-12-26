import { z } from 'zod';

const quote = z.string().trim().min(1).max(220);
const location = z.strictObject({ field: z.string().trim().min(1).max(64), quote });
const outcome = z.enum(['allow', 'hold', 'unclear']);

const termSchema = z.strictObject({
  term: z.string().trim().min(1).max(50),
  gloss: quote.nullable(),
});
export const spokenChecks = z.array(z.array(termSchema).max(16)).max(6);
// Repeated identical rows can occur when a term is used in several steps.
// Repair only an exact identity. Conflicting conclusions, missing steps and
// late citations are still rejected by the independent first-use check.
export function anchoredSpoken(
  input: z.infer<typeof spokenChecks>,
  narrations: readonly string[],
  lines: Readonly<Record<string, string>>,
) {
  if (input.length !== narrations.length) return input;
  const output: z.infer<typeof spokenChecks> = narrations.map(() => []);
  for (const [index, rows] of input.entries()) {
    for (const row of rows) {
      if (!narrations[index]?.includes(row.term)) return input;
      const first = narrations.findIndex((text) => text.includes(row.term));
      let gloss = row.gloss;
      if (gloss?.startsWith('@')) {
        const id = gloss.slice(1);
        const line = Object.hasOwn(lines, id) ? lines[id] : undefined;
        const location = /^step-(\d+)\.narration\/(\d+)$/u.exec(id);
        const firstLine = narrations[first]!.split(/(?<=[。！？!?])|\n+/u)
          .filter((s) => s.trim())
          .findIndex((s) => s.includes(row.term));
        if (
          !location ||
          Number(location[1]) > first + 1 ||
          (Number(location[1]) === first + 1 && Number(location[2]) > firstLine + 2) ||
          !line ||
          line.length > 220 ||
          !/[\p{Script=Han}]{3}/u.test(line.replaceAll(row.term, ''))
        )
          return input;
        gloss = line;
      }
      const target = output[first]!;
      const old = target.find((entry) => entry.term === row.term);
      if (old && old.gloss !== gloss) return input;
      if (!old) target.push({ term: row.term, gloss });
      if (target.length > 16) return input;
    }
  }
  return output;
}

export const deliveryReviewSchema = z.strictObject({
  condition: z
    .strictObject({
      basis: location,
      restatement: location,
      action: quote,
      case: z.string().trim().min(1).max(480),
      fromBasis: outcome,
      fromRestatement: outcome,
    })
    .nullable(),
  // Historical audits recorded one term for the entire draft.
  spoken: z.union([termSchema.nullable(), spokenChecks]),
});

export function deliveryReviewIssues(
  { condition, spoken }: z.infer<typeof deliveryReviewSchema>,
  draft: ReadonlyMap<string, string>,
  task: ReadonlyMap<string, string>,
  edits: readonly { quote: string; field?: string }[],
  misplaced?: (step: number, start: number, length: number) => void,
) {
  const issues: string[] = [];
  if (condition) {
    const { basis, restatement } = condition;
    const basisText = task.get(basis.field) ?? draft.get(basis.field);
    const teachingField = /^step-\d+\.(title|body|caption|diagram|narration)$/;
    const restatedText = draft.get(restatement.field);
    if (
      (!task.has(basis.field) && !teachingField.test(basis.field)) ||
      !basisText?.includes(basis.quote) ||
      !teachingField.test(restatement.field) ||
      !restatedText?.includes(restatement.quote) ||
      (basis.field === restatement.field &&
        (basis.quote.includes(restatement.quote) || restatement.quote.includes(basis.quote)))
    ) {
      issues.push(
        'Cite distinct, literal passages for the original rule and its learner-visible restatement.',
      );
    }
    if (
      condition.fromBasis !== condition.fromRestatement &&
      !edits.some(
        (e) =>
          (!e.field || e.field === restatement.field) &&
          restatedText?.includes(e.quote) &&
          (e.quote.includes(restatement.quote) || restatement.quote.includes(e.quote)),
      )
    ) {
      issues.push(
        'Different outcomes for the same case require an edit quoting the conflicting restatement.',
      );
    }
  }
  const narrations = [...draft]
    .filter(([field]) => field.endsWith('.narration'))
    .map(([, text]) => text);
  if (Array.isArray(spoken)) {
    const seen = new Set<string>();
    if (spoken.length !== narrations.length) issues.push('Check each narration once in order.');
    spoken.forEach((items, index) => {
      for (const { term } of items) {
        if (seen.has(term) || narrations.findIndex((text) => text.includes(term)) !== index)
          issues.push('List each term once at its first spoken step.');
        seen.add(term);
      }
    });
  }
  for (const { term, gloss } of Array.isArray(spoken) ? spoken.flat() : spoken ? [spoken] : []) {
    const first = narrations.findIndex((text) => text.includes(term));
    const firstUse = narrations[first];
    const sentences = firstUse?.split(/(?<=[。！？!?])|\n+/u) ?? [];
    const mention = sentences.findIndex((sentence) => sentence.includes(term));
    const firstMention = sentences[mention];
    const introduction = sentences.slice(0, mention + 2).join('');
    const heard = [...narrations.slice(0, first), introduction];
    const invalidGloss =
      gloss !== null &&
      (gloss.startsWith('@') || gloss === term || !heard.some((text) => text.includes(gloss)));
    // Only one visible term, one known exact position, and a positive decision.
    // A missing explanation requires a blocking edit, never a citation-only repair.
    if (
      invalidGloss &&
      firstUse &&
      firstMention &&
      misplaced &&
      Array.isArray(spoken) &&
      spoken[first]?.length === 1 &&
      spoken[first]?.[0]?.term === term
    ) {
      misplaced(first, firstUse.indexOf(term), term.length);
      continue;
    }
    if (
      !firstUse ||
      !firstMention ||
      invalidGloss ||
      (gloss === null &&
        !edits.some(
          (e) =>
            (!e.field || e.field === 'step-' + (first + 1) + '.narration') &&
            firstUse.includes(e.quote) &&
            e.quote.includes(term) &&
            (firstMention.includes(e.quote) || e.quote.includes(firstMention.trim())),
        ))
    ) {
      issues.push(
        'Use a literal spoken term and an explanation heard by its first step, or quote that first use in an edit.',
      );
    }
  }
  return issues;
}
