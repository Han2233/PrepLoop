import { auditReading } from './audit-scope';
import type { LessonAudit, LessonDraft } from './schema';

// Only displayed labels are addressable. Edges, IDs and HTML are never write targets.
export function diagramLines(draft: LessonDraft) {
  const result: Record<string, string> = {};
  draft.steps.forEach(({ diagram }, index) => {
    const labels =
      diagram?.kind === 'flow'
        ? [...diagram.nodes.map((n) => n.label), ...diagram.edges.map((e) => e.label)]
        : diagram?.kind === 'sequence'
          ? [...diagram.participants.map((p) => p.label), ...diagram.messages.map((m) => m.text)]
          : [];
    let i = 0;
    for (const label of labels)
      if (label) result['step-' + (index + 1) + '.diagram/' + ++i] = label;
  });
  return result;
}

export function targetLines(draft: LessonDraft) {
  const fields = new Map<string, string>();
  draft.steps.forEach((step, i) => {
    const key = 'step-' + (i + 1) + '.';
    fields.set(key + 'body', step.body);
    fields.set(key + 'narration', step.narration);
    if (step.diagram) fields.set(key + 'caption', step.diagram.caption);
  });
  return { ...auditReading(fields), ...diagramLines(draft) };
}

export function auditFields(draft: LessonDraft) {
  const questions = [
    ...draft.steps.flatMap((step) => (step.check ? [step.check] : [])),
    ...draft.practice,
  ];
  const draftFields = new Map<string, string>([['title', draft.title]]);
  draft.objectives.forEach((line, i) => draftFields.set('objective-' + (i + 1), line));
  draft.steps.forEach((step, i) => {
    const prefix = 'step-' + (i + 1) + '.';
    draftFields.set(prefix + 'title', step.title);
    draftFields.set(prefix + 'body', step.body);
    draftFields.set(prefix + 'narration', step.narration);
    if (step.diagram) {
      draftFields.set(prefix + 'caption', step.diagram.caption);
      draftFields.set(
        prefix + 'diagram',
        step.diagram.kind === 'mermaid' ? step.diagram.code : JSON.stringify(step.diagram),
      );
    }
  });
  questions.forEach((q, i) => {
    const prefix = 'question-' + (i + 1) + '.';
    draftFields.set(prefix + 'prompt', q.prompt);
    draftFields.set(prefix + 'answer', q.answer);
    draftFields.set(prefix + 'explanation', q.explanation);
    if (q.kind === 'single_choice')
      q.options.forEach((o, j) => draftFields.set(prefix + 'option-' + (j + 1), o));
  });
  return draftFields;
}

// A long sentence or unlabelled drawing can exceed the stored quotation limit.
// Chunks remain contiguous substrings. Splitting by code point keeps surrogate pairs intact.
export function indexedLines(draft: LessonDraft, fields = auditFields(draft)) {
  const originals = {
    ...targetLines(draft),
    ...Object.fromEntries(
      [...fields].filter(([key]) => !/^step-\d+\.(body|narration|caption)$/u.test(key)),
    ),
  };
  const lines: Record<string, string> = {};
  for (const [key, text] of Object.entries(originals)) {
    if (text.length <= 220) lines[key] = text;
    else
      text.match(/[\s\S]{1,110}/gu)?.forEach((chunk, index) => {
        const literal = chunk.trim();
        if (literal) lines[key + '/chunk-' + (index + 1)] = literal;
      });
  }
  return lines;
}

export function linkedEdits(draft: LessonDraft, edits: LessonAudit['edits']) {
  const lines = { ...targetLines(draft), ...indexedLines(draft) };
  const result: LessonAudit['edits'] = [];
  for (const edit of edits) {
    result.push(edit);
    for (const id of edit.related ?? []) {
      if (!Object.hasOwn(lines, id)) return;
      result.push({ ...edit, field: id.split('/')[0]!, quote: lines[id]!, related: [] });
    }
  }
  return result;
}

// An unresolved prior issue must point to a blocking edit on the current draft.
// A reference to a changed sentence alone is not evidence of resolution.
export function recheckIssue(
  audit: LessonAudit,
  prior: LessonAudit['edits'],
  lines: Record<string, string>,
  fields: Iterable<string> = Object.values(lines),
) {
  const results = audit.rechecks ?? [];
  const visible = [...fields];
  if (results.length !== prior.length) return true;
  return results.some((r, i) => {
    if (r.prior !== i + 1) return true;
    if (r.line !== null && !Object.hasOwn(lines, r.line)) return true;
    if (r.outcome === 'resolved') return r.edit !== null || r.line === null;
    if (r.outcome === 'removed')
      return (
        r.edit !== null ||
        r.line !== null ||
        visible.some((field) => field.includes(prior[i]!.quote))
      );
    if (!r.edit) return true;
    const issue = audit.edits[r.edit - 1];
    return !issue || issue.severity === 'polish';
  });
}

// A second change can otherwise undo the first correction, especially when
// the author has to rebuild an entire step to preserve alignment.
export function retainedChecks(edits: LessonAudit['edits'], checks: LessonAudit['rechecks']) {
  return (checks ?? []).flatMap((row) => {
    const edit = edits[row.prior - 1];
    if (!edit || !['removed', 'resolved'].includes(row.outcome)) return [];
    return [{ verify: edit.verify ?? edit.instruction, reason: row.reason, line: row.line }];
  });
}
export type RetainedChecks = ReturnType<typeof retainedChecks>;
