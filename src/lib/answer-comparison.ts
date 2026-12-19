import type { ReportFinding, ReportQuestion, ReportSpeech } from './review-detail';

export const comparisonPath = (projectId: string, qaItemId: string, reviewId: string) =>
  '/projects/' + projectId + '/compare/' + qaItemId + '?review=' + reviewId;

export function comparisonSide(
  reportId: string,
  report: {
    rubric: string;
    questionsVersion: string;
    completedAt: Date | null;
    speech: ReportSpeech[];
  },
  qa: ReportQuestion,
) {
  const text = (ids: string[]) =>
    ids.map((id) => report.speech.find((s) => s.id === id)?.text ?? '').join('\n');
  return {
    reportId,
    qaId: qa.id,
    question: text(qa.questionIds),
    answer: text(qa.answerIds),
    answerIds: qa.answerIds,
    findings: qa.findings,
    criteria: qa.criteria ?? [],
    rubric: report.rubric,
    questionsVersion: report.questionsVersion,
    completedAt: report.completedAt,
  };
}

export function alignAnswers(
  before: ReturnType<typeof comparisonSide>,
  after: ReturnType<typeof comparisonSide>,
) {
  const ids = new Set([...before.criteria, ...after.criteria].map((c) => c.criterionId));
  const rows = [...ids].map((id) => {
    const cell = (side: typeof before) => ({
      description: side.criteria.find((c) => c.criterionId === id)?.description,
      findings: side.findings.filter((f) => f.criterionId === id),
    });
    return { id, before: cell(before), after: cell(after) };
  });
  const unassigned = (entries: ReportFinding[]) =>
    entries.filter((f) => !f.criterionId || !ids.has(f.criterionId));
  return {
    before,
    after,
    rows,
    unassigned: [unassigned(before.findings), unassigned(after.findings)],
    questionChanged:
      before.question !== after.question || before.questionsVersion !== after.questionsVersion,
    rubricChanged:
      before.rubric !== after.rubric ||
      rows.some((r) => r.before.description !== r.after.description),
  };
}
