import { z } from 'zod';
import { lessonIssueLocation } from '../../ai/lesson-schema-retry';
import { targetLines } from '../../agents/tutor/audit-links';
import type { lessonProgressSchema, planCheckpointSchema } from './index';

export const counters = z.object({
  schemaAt: z.partialRecord(lessonIssueLocation, z.int().nonnegative()).default({}),
  resumes: z.number().int().nonnegative().default(0),
  malformed: z.number().int().nonnegative().default(0),
  field: z.number().int().nonnegative().default(0),
  evidence: z.number().int().nonnegative().default(0),
  constraint: z.number().int().nonnegative().default(0),
});

// Track the observed locations, not a guess at whether the underlying problem
// was solved. A rewritten passage can receive a new finding on the same rule.
export function lessonDiagnostics(
  state: z.infer<typeof lessonProgressSchema> | z.infer<typeof planCheckpointSchema>,
  counts: z.infer<typeof counters>,
) {
  if (!('initial' in state)) return { counts };
  const versions = [
    { audit: state.audit, reason: 'initial', local: false, draft: state.initial },
    ...(state.revisions ?? []),
  ];
  let prior: string[] = [];
  return {
    counts,
    widget: state.widget ? ('widget' in state.widget ? 'generated' : 'rejected') : 'none',
    parallel: !!state.detached,
    widgetMatches: state.widgetReview?.output.matches,
    rounds: versions.map(({ audit, reason, local, draft }, index) => {
      const before = versions[index - 1]?.draft.output;
      const oldLines = before ? targetLines(before) : {};
      const lines = targetLines(draft.output);
      const matches = (field: string | undefined, quote: string, source: Record<string, string>) =>
        Object.entries(source).filter(
          ([key, line]) => key.split('/')[0] === field && line.includes(quote),
        );

      const keys = (audit?.output.edits ?? []).map((e) => JSON.stringify([e.field, e.quote]));
      const previous = prior;
      prior = keys;
      return {
        strategy: index === 0 ? 'initial' : local ? 'patch' : 'rewrite',
        reason,
        ...(audit?.proof && {
          verification: {
            checkedSteps: audit.proof.checks.length,
            problems: audit.proof.problems.map((p) => p.problem),
            reused: audit.proof.reused,
            probe: state.plan?.output.workedExample?.probe?.kind,
          },
        }),
        ...(audit && {
          missing: audit.output.checks.filter((c) => c.task === null).length,
          checks: (audit.output.reviews ?? []).map((r) => r.kind),
          moreIssues: audit.output.moreIssues ?? false,
          rechecks: audit.output.rechecks?.map((r) => ({
            prior: r.prior,
            outcome: r.outcome,
            edit: r.edit,
          })),
          issues: audit.output.edits.map((e, i) => {
            const repeated = audit.output.rechecks?.some((r) => r.edit === i + 1);
            const current = matches(e.field, e.quote, lines);
            const priorMatches = matches(e.field, e.quote, oldLines);
            // A newly written sentence is not necessarily a new semantic error.
            const source = !before
              ? 'initial'
              : repeated
                ? 'unresolved'
                : current.length !== 1
                  ? 'unknown'
                  : priorMatches.some(([, line]) => line === current[0]![1])
                    ? 'unchanged'
                    : local && !priorMatches.length
                      ? 'changed'
                      : 'unknown';
            return {
              source,
              ...audit.assessments?.[i],
              impact: e.impact,
              locations: current.map(([id]) => id),
              related: e.related,
              previouslyPresent: before ? priorMatches.length > 0 : undefined,
              linked: e.related?.length ?? 0,
              field: e.field,
              severity: e.severity ?? 'unclassified',
              seen: previous.includes(keys[i]!),
            };
          }),
          noLongerQuoted: previous.flatMap((k, i) => (keys.includes(k) ? [] : [i + 1])),
        }),
      };
    }),
  };
}
