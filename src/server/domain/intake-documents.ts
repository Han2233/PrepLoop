import { documentKinds, type DocumentKind } from '../../lib/project-documents';

/** A goal shorter than this cannot plausibly contain a pasted résumé or job description. */
export const minPastedDocumentChars = 120;

/**
 * - `provided`: an attachment or a version the user saved, nothing to confirm.
 * - `from_goal`: the planner copied this text out of the goal; the user should check it is complete.
 * - `missing`: no current version. `goalMayContain` says whether the goal is long enough to hold one.
 */
export type IntakeDocumentState = 'provided' | 'from_goal' | 'missing';

/** The goal without the excerpts already saved as documents. */
export function goalRemainder(goal: string, excerpts: readonly (string | null)[]) {
  let rest = goal;
  for (const excerpt of excerpts) if (excerpt) rest = rest.replaceAll(excerpt, '');
  return rest.trim();
}

export function intakeDocumentStatus(input: {
  goal: string;
  excerpts: Record<DocumentKind, string | null>;
  current: Record<DocumentKind, { text: string; sourceAssetId: string | null } | null>;
}) {
  const remainder = goalRemainder(input.goal, Object.values(input.excerpts));
  const goalMayContain = remainder.length >= minPastedDocumentChars;
  const kinds = documentKinds.map((kind) => {
    const document = input.current[kind];
    const excerpt = input.excerpts[kind];
    const state: IntakeDocumentState = !document
      ? 'missing'
      : !document.sourceAssetId && excerpt !== null && document.text === excerpt
        ? 'from_goal'
        : 'provided';
    return [kind, state] as const;
  });
  const states = Object.fromEntries(kinds) as Record<DocumentKind, IntakeDocumentState>;
  return {
    states,
    goalMayContain,
    /** Something the learner should confirm or save before relying on the route and interviews. */
    needsReview: kinds.some(
      ([, state]) => state === 'from_goal' || (state === 'missing' && goalMayContain),
    ),
  };
}
