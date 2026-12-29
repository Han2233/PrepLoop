import {
  computeScoreDelta,
  type QuestionCoachInsight,
  type ReviewCoachSummary,
  type ScoreDelta,
} from './review-coach';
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
    coachSummary?: ReviewCoachSummary | null;
  },
  qa: ReportQuestion,
) {
  const text = (ids: string[]) =>
    ids.map((id) => report.speech.find((s) => s.id === id)?.text ?? '').join('\n');
  const coach: QuestionCoachInsight | null = report.coachSummary?.byQuestion[qa.id] ?? null;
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
    ...(coach ? { coach } : {}),
  } as {
    reportId: string;
    qaId: string;
    question: string;
    answer: string;
    answerIds: string[];
    findings: ReportFinding[];
    criteria: NonNullable<ReportQuestion['criteria']>;
    rubric: string;
    questionsVersion: string;
    completedAt: Date | null;
    coach?: QuestionCoachInsight | null;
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

  const beforeScore = before.coach?.rubricScore ?? null;
  const afterScore = after.coach?.rubricScore ?? null;
  const scoreDelta: ScoreDelta | null =
    afterScore?.delta ??
    (beforeScore && afterScore ? computeScoreDelta(beforeScore, afterScore) : null);

  return {
    before,
    after,
    rows,
    unassigned: [unassigned(before.findings), unassigned(after.findings)],
    scoreDelta,
    questionChanged:
      before.question !== after.question || before.questionsVersion !== after.questionsVersion,
    rubricChanged:
      before.rubric !== after.rubric ||
      rows.some((r) => r.before.description !== r.after.description),
  };
}
