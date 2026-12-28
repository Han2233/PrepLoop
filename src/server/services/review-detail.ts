import { materialForTurn } from '../domain/interview-material';
import { speechRange } from '../../lib/review-audio';
import { feedbackGroup, type ReportFinding, type ReportQuestion } from '../../lib/review-detail';
import { readProject } from '../db/repositories/projects';
import { readCompletedReview, readReviewArchive } from '../db/repositories/reviews';
import { locateAnswerEvidence } from '../domain/skill-status';
import type { ServiceContext } from './context';
import { extractReviewCoachSummary } from './reviews';

export async function reviewDetail(ctx: ServiceContext, projectId: string, reviewId: string) {
  const [project, saved] = await Promise.all([
    readProject(ctx, projectId),
    readCompletedReview(ctx, projectId, reviewId),
  ]);
  if (!project || !saved) return null;
  const { report, items, findings } = saved;
  const archive = await readReviewArchive(ctx, report);
  if (!archive) return null;
  const speechById = new Map(archive.speech.map((u) => [u.id, u]));
  const mainNumbers = new Map(
    items.filter(({ qa }) => !qa.parentQaItemId).map(({ qa }, i) => [qa.id, i + 1]),
  );
  const skillNames = new Map(
    archive.interview.state.plan.flatMap((t) => t.skillIds.map((id) => [id, t.focus] as const)),
  );
  const clipsByUtterance = new Map<string, string>();
  const questions: ReportQuestion[] = items.map(({ item, qa }) => {
    const turn = archive.interview.state.turns.find((t) => t.seq === qa.seq);
    if (
      turn?.answerAudioId &&
      qa.answerUtteranceIds.length === 1 &&
      archive.interview.source !== 'upload'
    )
      clipsByUtterance.set(qa.answerUtteranceIds[0]!, turn.answerAudioId);
    const entries = findings
      .filter((f) => f.qaItemId === qa.id && f.stage === 'verified')
      .sort((a, b) => (a.decision?.draftId ?? 0) - (b.decision?.draftId ?? 0));
    const main = mainNumbers.get(qa.parentQaItemId ?? qa.id) ?? qa.seq;
    const feedback = entries.flatMap((entry): ReportFinding[] => {
      if (!entry.verdict) return [];
      const f = entry.finding;
      // Unverified draft claims must never appear as established feedback.
      const accepted = entry.verdict === 'keep' || entry.verdict === 'revise';
      const finding = accepted ? f : null;
      const evidence = (finding?.evidence ?? [])
        .flatMap(({ revisionId, utteranceId, charStart, charEnd, quote }) => {
          const u = speechById.get(utteranceId);
          const span =
            u && locateAnswerEvidence(u, { revisionId, utteranceId, charStart, charEnd, quote });
          return span ? [span] : [];
        })
        .sort(
          (a, b) =>
            Number(qa.answerUtteranceIds.includes(b.utteranceId)) -
            Number(qa.answerUtteranceIds.includes(a.utteranceId)),
        );
      return [
        {
          id: entry.id,
          verdict: entry.verdict,
          ...(entry.verdict === 'insufficient_evidence' &&
            entry.validationErrors.includes('invalid_material_evidence') && {
              materialUnverified: true as const,
            }),
          issueType: finding?.issueType ?? null,
          claim: finding?.claim ?? '',
          skill: finding ? (skillNames.get(finding.skillId) ?? null) : null,
          skillId: finding?.skillId ?? null,
          criterionId: finding?.criterionId ?? null,
          criterion:
            item.criteria.find((c) => c.criterionId === finding?.criterionId)?.description ?? null,
          demonstration: finding?.demonstration,
          evidence,
          reason: entry.verdictReason,
          action: finding ? entry.nextAction : null,
          sources: (finding?.references ?? []).flatMap((ref) => {
            const hit = item.retrievalSnapshot.hits.find(
              (h) =>
                h.passageId === ref.passageId &&
                h.cardId === ref.cardId &&
                h.cardVersion === ref.cardVersion,
            );
            return hit
              ? [{ id: hit.passageId, title: hit.sourceTitle, url: hit.sourceUrl, text: hit.text }]
              : [];
          }),
        },
      ];
    });
    return {
      id: qa.id,
      material: materialForTurn(archive.interview.state, turn),
      supplements: archive.interview.state.retake?.supplements,
      original:
        qa.retakeOfReviewId && qa.retakeOfQaItemId
          ? { reviewId: qa.retakeOfReviewId, qaItemId: qa.retakeOfQaItemId }
          : undefined,
      criteria: item.criteria,
      main,
      followUp: qa.followUpIndex,
      focus: archive.interview.state.plan[main - 1]?.focus ?? null,
      questionIds: qa.questionUtteranceIds,
      answerIds: qa.answerUtteranceIds,
      answered: item.status === 'reviewed',
      findings: feedback,
    };
  });
  const recordingId = archive.interview.source === 'upload' ? archive.mediaAssetId : null;
  const coachSummary = extractReviewCoachSummary(
    items.map(({ item }) => item),
    findings,
  );
  return {
    recordingId,
    projectTitle: project.title,
    projectId,
    interviewId: report.interviewId,
    revision: archive.revisionNo,
    revisionId: report.revisionId,
    recordingRevisionId: archive.interview.source === 'upload' ? report.revisionId : null,
    questionsVersion: report.questionsVersion,
    rubric: report.rubricVersion,
    roleVersion: report.roleConfigVersion,
    completedAt: report.completedAt,
    coachSummary,
    models: [
      ...new Set(
        items.flatMap(({ item }) => item.calls.map((c) => c.responseModel ?? c.requestedModel)),
      ),
    ],
    questions,
    speech: archive.speech.map((u) => ({
      id: u.id,
      role: u.speakerRole,
      text: u.text,
      audioId: clipsByUtterance.get(u.id),
      range: recordingId ? speechRange(u.timingPrecision, u.startMs, u.endMs) : null,
    })),
  };
}

/**
 * How many kept findings of a completed review were demonstrated, need practice or need
 * clarification, counted the same way as the review page overview (O1-22).
 */
export async function reviewGroupCounts(ctx: ServiceContext, projectId: string, reviewId: string) {
  const report = await reviewDetail(ctx, projectId, reviewId);
  if (!report) return null;
  const counts = { demonstrated: 0, practice: 0, clarify: 0 };
  for (const finding of report.questions.flatMap((q) => q.findings)) {
    const group = feedbackGroup(finding);
    if (group !== 'withdrawn' && group !== 'unverified') counts[group]++;
  }
  return counts;
}
