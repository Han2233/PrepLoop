import { z } from 'zod';
import { linkedEdits } from './audit-links';
import { effectiveSeverity } from './audit-scope';
import type { LessonAudit, LessonDraft } from './schema';

export const assessmentSchema = z.object({
  raw: z.enum(['critical', 'clarity', 'polish', 'unclassified', 'program']),
  rule: z.enum([
    'model',
    'instruction',
    'impact',
    'statistics',
    'population',
    'progression',
    'condition',
    'timing',
    'spoken',
    'coverage',
    'opening',
    'comparison',
    'counterexample',
  ]),
  criteria: z.array(z.int().positive()),
});
export type Assessment = z.infer<typeof assessmentSchema>;
type Edit = LessonAudit['edits'][number];

function applies(edit: Edit, field: string, fields: ReadonlyMap<string, string>) {
  return (!edit.field || edit.field === field) && fields.get(field)?.includes(edit.quote);
}

// A conflicting condition or failed specialist check belongs to its own
// anchors, not all edits on this draft. Unknown severity still blocks release.
export function assessEdits(
  audit: LessonAudit,
  draft: LessonDraft,
  fields: ReadonlyMap<string, string>,
) {
  const { timeCheck, delivery } = audit;
  const spoken = delivery?.spoken;
  const unresolved = (Array.isArray(spoken) ? spoken.flat() : spoken ? [spoken] : []).filter(
    (row) => row.gloss === null,
  );
  const condition = delivery?.condition;
  const missing = audit.checks.filter((c) => c.task === null).map((c) => c.criterion);
  const assessments: Assessment[] = [];
  const edits = audit.edits.map((edit) => {
    const anchors = linkedEdits(draft, [edit]) ?? [edit];
    const refersTo = (field: string) => anchors.some((e) => applies(e, field, fields));
    const review = audit.reviews?.find((r) => r.conclusion === 'revise' && refersTo(r.field));
    const timing =
      timeCheck?.verdict === 'revise' &&
      [timeCheck.observation, timeCheck.later, timeCheck.decidingEvidence].some((r) =>
        refersTo(r.field),
      );
    const conflict =
      condition &&
      condition.fromBasis !== condition.fromRestatement &&
      anchors.some(
        (e) =>
          applies(e, condition.restatement.field, fields) &&
          (e.quote.includes(condition.restatement.quote) ||
            condition.restatement.quote.includes(e.quote)),
      );
    const speech = unresolved.some(({ term }) => {
      const first = [...fields].find(
        ([id, text]) => id.endsWith('.narration') && text.includes(term),
      );
      return first && anchors.some((e) => applies(e, first[0], fields) && e.quote.includes(term));
    });
    const coverage =
      missing.length > 0 &&
      (edit.criteria?.some((id) => missing.includes(id)) || audit.edits.length === 1);
    const hard =
      review?.kind ??
      (timing ? 'timing' : conflict ? 'condition' : coverage ? 'coverage' : undefined);
    let severity = effectiveSeverity(edit, !!hard);
    if (speech && severity === 'polish') severity = 'clarity';
    assessments.push({
      raw: edit.severity ?? 'unclassified',
      rule:
        hard ??
        (speech
          ? 'spoken'
          : !edit.severity || severity === edit.severity
            ? 'model'
            : edit.impact && edit.impact !== 'style'
              ? 'impact'
              : 'instruction'),
      criteria: edit.criteria ?? (coverage ? missing : []),
    });
    return edit.severity ? { ...edit, severity } : edit;
  });
  return { edits, assessments };
}
