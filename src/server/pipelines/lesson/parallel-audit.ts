import { z } from 'zod';
import { assessmentSchema } from '../../agents/tutor/assessment';
import { lessonAuditSchema, type LessonAudit } from '../../agents/tutor/schema';

export const callSchema = z.object({
  invocationId: z.uuid(),
  attempt: z.int().positive(),
  promptRef: z.string(),
  responseModel: z.string().nullable(),
  requestedModel: z.string(),
});
export const reviewRecord = z.object({
  output: lessonAuditSchema,
  call: callSchema,
  assessments: z.array(assessmentSchema).max(5).optional(),
});
type Record = z.infer<typeof reviewRecord>;
export type Shadow = 'off' | 'tightened' | 'grouped';

// Both reviews refer to the same draft and the same prior issue numbers.
// Keep the two original decisions for inspection. The union is only the work
// list for the next revision; it cannot turn missing evidence into a pass.
export function compareReviews(primary: Record, other: Record) {
  const left = primary.output,
    right = other.output;
  if (
    left.checks.length !== right.checks.length ||
    left.checks.some((c, i) => c.criterion !== right.checks[i]?.criterion) ||
    (left.rechecks?.length ?? 0) !== (right.rechecks?.length ?? 0)
  )
    throw new Error('Mismatched review scope');
  const edits = [...left.edits];
  let moreIssues = !!(left.moreIssues || right.moreIssues);
  const assessments = [...(primary.assessments ?? [])];
  const ids = right.edits.map((edit, i) => {
    const prior = edits.findIndex(
      (e) =>
        e.field === edit.field &&
        e.quote === edit.quote &&
        e.instruction === edit.instruction &&
        e.verify === edit.verify &&
        e.severity === edit.severity &&
        e.impact === edit.impact &&
        JSON.stringify(e.related) === JSON.stringify(edit.related) &&
        JSON.stringify(e.criteria) === JSON.stringify(edit.criteria),
    );
    if (prior !== -1) return prior + 1;
    if (edits.length >= 5) {
      moreIssues = true;
      return null;
    }
    edits.push(edit);
    const report = other.assessments?.[i];
    if (report) assessments.push(report);
    return edits.length;
  });
  const rechecks = left.rechecks?.map((entry, i) => {
    const comparison = right.rechecks![i]!;
    if (comparison.outcome !== 'open' && comparison.outcome !== 'uncertain') return entry;
    const edit = comparison.edit && ids[comparison.edit - 1];
    if (!edit) {
      moreIssues = true;
      return entry;
    }
    return { ...comparison, edit };
  });
  const output: LessonAudit = {
    ...left,
    edits,
    moreIssues,
    rechecks,
    checks: left.checks.map((check, i) =>
      right.checks[i]!.task === null ? right.checks[i]! : check,
    ),
  };
  return { output, call: primary.call, assessments, comparison: { primary, other } };
}
