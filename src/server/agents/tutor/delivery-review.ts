import { z } from 'zod';

const quote = z.string().trim().min(1).max(220);
const location = z.strictObject({ field: z.string().trim().min(1).max(64), quote });
const outcome = z.enum(['allow', 'hold', 'unclear']);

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
  spoken: z
    .strictObject({ term: z.string().trim().min(1).max(50), gloss: quote.nullable() })
    .nullable(),
});

export function deliveryReviewIssues(
  { condition, spoken }: z.infer<typeof deliveryReviewSchema>,
  draft: ReadonlyMap<string, string>,
  task: ReadonlyMap<string, string>,
  edits: readonly { quote: string }[],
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
          restatedText?.includes(e.quote) &&
          (e.quote.includes(restatement.quote) || restatement.quote.includes(e.quote)),
      )
    ) {
      issues.push(
        'Different outcomes for the same case require an edit quoting the conflicting restatement.',
      );
    }
  }
  if (spoken) {
    const narrations = [...draft]
      .filter(([field]) => field.endsWith('.narration'))
      .map(([, text]) => text);
    const { term, gloss } = spoken;
    const first = narrations.findIndex((text) => text.includes(term));
    const firstUse = narrations[first];
    const sentences = firstUse?.split(/(?<=[。！？!?])|\n+/u) ?? [];
    const mention = sentences.findIndex((sentence) => sentence.includes(term));
    const firstMention = sentences[mention];
    const introduction = sentences.slice(0, mention + 2).join('');
    const heard = [...narrations.slice(0, first), introduction];
    if (
      !firstUse ||
      !firstMention ||
      (gloss !== null && (gloss === term || !heard.some((text) => text.includes(gloss)))) ||
      (gloss === null &&
        !edits.some(
          (e) =>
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
