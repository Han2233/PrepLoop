import { z } from 'zod';
import { spokenChecks } from './delivery-review';
import { currentLessonAuditSchema, type LessonAudit } from './schema';

export type AuditContract = 'classic' | 'tightened' | 'grouped';
interface Requirements {
  priorCount: number;
  criteriaCount: number;
  reviewKinds: NonNullable<LessonAudit['reviews']>[number]['kind'][];
  steps: string[];
  openingCount: number;
  temporal: boolean;
  indexed?: Record<string, string>;
  currentLines: Readonly<Record<string, string>>;
}

const shape = currentLessonAuditSchema.shape;
const edit = shape.edits.element.required();
const line = z.string().trim().min(1).max(70);
const numbered = edit.omit({ field: true, quote: true, severity: true }).extend({
  line,
  related: z.array(line).max(16),
});

function groupedEdits(indexed: Record<string, string>) {
  return z
    .array(numbered)
    .max(3)
    .transform((rows, ctx) => {
      return rows.map(({ line, ...rest }, index) => {
        const used = new Set<string>();
        for (const [position, ref] of [line, ...rest.related].entries()) {
          const primary = position === 0;
          const duplicate = used.has(ref);
          if (duplicate || !Object.hasOwn(indexed, ref) || (!primary && ref.includes('.widget'))) {
            ctx.addIssue({
              code: 'custom',
              path: [index, primary ? 'line' : 'related'],
              params: { rule: duplicate ? 'duplicate_reference' : 'invalid_reference' },
              message: 'Choose a distinct line id from the draft.',
            });
          }
          used.add(ref);
        }
        const severity: 'polish' | 'clarity' | 'critical' =
          rest.impact === 'style' ? 'polish' : rest.impact === 'blocked' ? 'clarity' : 'critical';
        return {
          ...rest,
          line,
          severity,
          field: line.split('/')[0]!,
          quote: Object.hasOwn(indexed, line) ? indexed[line]! : '',
        };
      });
    });
}

// One input schema drives both the model's JSON instructions and the first validation pass.
// Its output still goes through the full legacy semantic validator before any audit is trusted.
export function auditContract(mode: AuditContract, requirements: Requirements) {
  if (mode === 'classic') return;
  const { indexed, priorCount, criteriaCount, steps, reviewKinds, openingCount, temporal } =
    requirements;
  const check = shape.checks.element.extend({
    task: z.enum(steps).nullable(),
    criterion: criteriaCount
      ? z.int().positive().max(criteriaCount)
      : shape.checks.element.shape.criterion,
  });
  const review = shape.reviews.unwrap().element;
  const checks = z.array(check).length(criteriaCount);
  const reviews = z
    .array(reviewKinds.length ? review.extend({ kind: z.enum(reviewKinds) }) : review)
    .length(reviewKinds.length);
  const rechecks = shape.rechecks.unwrap().length(priorCount);
  return currentLessonAuditSchema
    .extend({
      moreIssues: z.boolean(),
      checks,
      reviews,
      rechecks,
      timeCheck: temporal ? shape.timeCheck.unwrap() : shape.timeCheck,
      delivery: shape.delivery.extend({ spoken: spokenChecks.length(steps.length) }),
      reading: shape.reading.extend({ opening: shape.reading.shape.opening.length(openingCount) }),
      edits: indexed ? groupedEdits(indexed) : z.array(edit).max(3),
    })
    .superRefine((audit, ctx) => {
      audit.checks.forEach(({ task, criterion }, index) => {
        if (criterion !== index + 1)
          ctx.addIssue({
            code: 'custom',
            path: ['checks', index, 'criterion'],
            params: { rule: 'invalid_reference' },
            message: 'Use the supplied criterion order.',
          });
        if (
          task === null &&
          !audit.edits.some((e) => e.criteria.includes(criterion) && e.severity !== 'polish')
        )
          ctx.addIssue({
            code: 'custom',
            path: ['edits'],
            params: { rule: 'coverage' },
            message: 'A missing explanation needs a concrete edit.',
          });
      });
      audit.reviews.forEach(({ kind }, index) => {
        if (kind !== reviewKinds[index])
          ctx.addIssue({
            code: 'custom',
            path: ['reviews', index, 'kind'],
            params: { rule: 'invalid_reference' },
            message: 'Use the supplied review order.',
          });
      });
      // Two independent problems can refer to the same sentence. Only reject
      // duplicate links in a finding or a duplicate of that same finding.
      const seen = new Set<string>();
      audit.edits.forEach((edit, index) => {
        const id = 'line' in edit ? edit.line : edit.quote;
        const key = JSON.stringify([edit.field, id, edit.instruction, edit.verify]);
        const repeats =
          !indexed &&
          (new Set(edit.related).size !== edit.related.length ||
            edit.related.some(
              (ref) =>
                edit.quote === '@' + ref ||
                (ref.split('/')[0] === edit.field && edit.quote === requirements.currentLines[ref]),
            ));
        if (repeats || seen.has(key))
          ctx.addIssue({
            code: 'custom',
            path: ['edits', index, repeats ? 'related' : indexed ? 'line' : 'quote'],
            params: { rule: 'duplicate_reference' },
            message: 'Choose distinct references for each finding.',
          });
        seen.add(key);
        if (
          new Set(edit.criteria).size !== edit.criteria.length ||
          edit.criteria.some((id) => id > criteriaCount)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['edits', index, 'criteria'],
            params: { rule: 'invalid_reference' },
            message: 'Use distinct listed criteria.',
          });
      });
      if (!indexed) return;
      audit.rechecks.forEach((row, index) => {
        if ((row.outcome !== 'open' && row.outcome !== 'uncertain') || !row.edit || !row.line)
          return;
        const issue = audit.edits[row.edit - 1];
        if (
          !issue ||
          (!issue.related.includes(row.line) && (!('line' in issue) || issue.line !== row.line))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['rechecks', index, 'line'],
            params: { rule: 'conflict' },
            message: 'Link the unresolved check to its blocking issue.',
          });
      });
    })
    .transform((audit) => ({
      ...audit,
      rechecks: audit.rechecks.map((row) => {
        const issue = row.edit ? audit.edits[row.edit - 1] : undefined;
        if (
          row.line ||
          !issue ||
          !('line' in issue) ||
          typeof issue.line !== 'string' ||
          (row.outcome !== 'open' && row.outcome !== 'uncertain')
        )
          return row;
        return { ...row, line: issue.line };
      }),
      edits: audit.edits.map((entry) => {
        if (!('line' in entry)) return entry;
        const { line: _line, ...edit } = entry;
        return edit;
      }),
    }));
}
