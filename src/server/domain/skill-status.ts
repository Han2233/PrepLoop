import {
  answerEvidenceSchema,
  type AnswerEvidence,
  type IssueType,
  type SkillObservationKind,
  type SkillProgress,
  type VerificationVerdict,
} from '../../lib/review-status';

export interface SkillObservation {
  kind: SkillObservationKind;
  createdAt: Date;
  sourceType?: string;
  sourceId?: string;
  verdict?: VerificationVerdict | null;
  issueType?: IssueType | null;
  answeredAt?: Date | null;
  answerEvidence?: AnswerEvidence | null;
}

interface SourceUtterance {
  id: string;
  revisionId: string;
  speakerRole: string;
  text: string;
}

/** Only a candidate's exact words from the specified immutable revision can support a skill. */
export function locateAnswerEvidence(utterance: SourceUtterance, citation: AnswerEvidence) {
  const parsed = answerEvidenceSchema.safeParse(citation);
  if (!parsed.success || utterance.speakerRole !== 'candidate') return null;
  const { revisionId, utteranceId, charStart, charEnd, quote } = parsed.data;
  return revisionId === utterance.revisionId &&
    utteranceId === utterance.id &&
    charEnd <= utterance.text.length &&
    utterance.text.slice(charStart, charEnd) === quote
    ? parsed.data
    : null;
}

/** Call after a review verifies positive evidence for this skill on an owner-scoped candidate turn. */
export function buildDemonstratedObservation(
  utterance: SourceUtterance,
  review: {
    skillId: string;
    verdict: VerificationVerdict;
    summary: string;
    evidence: AnswerEvidence;
  },
) {
  if (review.verdict !== 'keep' && review.verdict !== 'revise') return null;
  const answerEvidence = locateAnswerEvidence(utterance, review.evidence);
  if (!answerEvidence) return null;
  return {
    kind: 'answer_evidence' as const,
    skillId: review.skillId,
    sourceType: 'utterance',
    sourceId: utterance.id,
    verdict: review.verdict,
    summary: review.summary,
    answerEvidence,
  };
}

export function isVerifiedGap(observation: SkillObservation) {
  return (
    observation.kind === 'finding' &&
    observation.sourceType === 'finding' &&
    (observation.verdict === 'keep' || observation.verdict === 'revise') &&
    (observation.issueType === 'knowledge_gap' ||
      observation.issueType === 'unclear_expression' ||
      observation.issueType === 'missing_project_detail') &&
    answerEvidenceSchema.safeParse(observation.answerEvidence).success
  );
}

export function demonstratedAnswer(observation: SkillObservation) {
  if (
    observation.kind !== 'answer_evidence' ||
    observation.sourceType !== 'utterance' ||
    observation.issueType != null ||
    (observation.verdict !== 'keep' && observation.verdict !== 'revise')
  )
    return null;
  const parsed = answerEvidenceSchema.safeParse(observation.answerEvidence);
  return parsed.success && parsed.data.utteranceId === observation.sourceId ? parsed.data : null;
}

export function reviewedRetakeAnswer(observation: SkillObservation) {
  if (
    observation.kind !== 'retake_reviewed' ||
    observation.sourceType !== 'review' ||
    !observation.answeredAt ||
    observation.answeredAt > observation.createdAt
  )
    return null;
  const parsed = answerEvidenceSchema.safeParse(observation.answerEvidence);
  return parsed.success ? parsed.data : null;
}

/** Return the observation that established the current state, so evidence links follow the same cycle. */
export function skillStateBasis<T extends SkillObservation>(
  observations: readonly T[],
): {
  progress: SkillProgress;
  basis: T | null;
} {
  const ordered = [...observations].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const gap = ordered.findLast(isVerifiedGap);
  if (!gap) {
    let best: { row: T; evidence: AnswerEvidence } | null = null;
    for (const row of ordered) {
      const evidence = demonstratedAnswer(row);
      if (
        evidence &&
        (!best ||
          row.createdAt > best.row.createdAt ||
          (row.createdAt.getTime() === best.row.createdAt.getTime() &&
            evidence.utteranceId > best.evidence.utteranceId))
      ) {
        best = { row, evidence };
      }
    }
    if (best)
      return { progress: { status: 'demonstrated', answer: best.evidence }, basis: best.row };
    const basis = ordered.findLast(
      (o) =>
        (o.sourceType === 'project_document' &&
          (o.kind === 'resume_claim' || o.kind === 'jd_requirement')) ||
        (o.sourceType === 'lesson' && o.kind === 'lesson_completed'),
    );
    return { progress: { status: 'unverified' }, basis: basis ?? null };
  }

  const lesson = ordered.find(
    (o) =>
      o.kind === 'lesson_completed' && o.sourceType === 'lesson' && o.createdAt > gap.createdAt,
  );
  if (!lesson) return { progress: { status: 'gap_found' }, basis: gap };
  const earlierTurns = new Set(
    ordered
      .filter((o) => o.createdAt <= lesson.createdAt)
      .map((o) => o.answerEvidence?.utteranceId),
  );
  const retake = ordered.findLast((row) => {
    const answer = reviewedRetakeAnswer(row);
    return (
      answer &&
      row.answeredAt &&
      row.answeredAt > lesson.createdAt &&
      !earlierTurns.has(answer.utteranceId)
    );
  });
  return retake
    ? { progress: { status: 'reassessed' }, basis: retake }
    : { progress: { status: 'studied' }, basis: lesson };
}

export function deriveSkillProgress(observations: readonly SkillObservation[]): SkillProgress {
  return skillStateBasis(observations).progress;
}
