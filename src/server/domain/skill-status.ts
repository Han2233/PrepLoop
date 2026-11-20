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

/** A later verified gap opens a new learning cycle, even after a previous retake. */
export function deriveSkillProgress(observations: readonly SkillObservation[]): SkillProgress {
  let lastGap = -Infinity;
  let latestAnswer: { time: number; evidence: AnswerEvidence } | null = null;
  for (const observation of observations) {
    const time = observation.createdAt.getTime();
    if (isVerifiedGap(observation)) lastGap = Math.max(lastGap, time);
    const evidence = demonstratedAnswer(observation);
    if (
      evidence &&
      (!latestAnswer ||
        time > latestAnswer.time ||
        (time === latestAnswer.time && evidence.utteranceId > latestAnswer.evidence.utteranceId))
    )
      latestAnswer = { time, evidence };
  }
  if (lastGap === -Infinity)
    return latestAnswer
      ? { status: 'demonstrated', answer: latestAnswer.evidence }
      : { status: 'unverified' };

  let firstLesson = Infinity;
  for (const observation of observations) {
    const time = observation.createdAt.getTime();
    if (
      observation.kind === 'lesson_completed' &&
      observation.sourceType === 'lesson' &&
      time > lastGap
    )
      firstLesson = Math.min(firstLesson, time);
  }
  if (firstLesson === Infinity) return { status: 'gap_found' };
  const earlierTurns = new Set(
    observations
      .filter((entry) => entry.createdAt.getTime() <= firstLesson)
      .map((entry) => entry.answerEvidence?.utteranceId),
  );
  const reviewed = observations.some((entry) => {
    const answer = reviewedRetakeAnswer(entry);
    return (
      answer &&
      entry.answeredAt &&
      entry.answeredAt.getTime() > firstLesson &&
      !earlierTurns.has(answer.utteranceId)
    );
  });
  return { status: reviewed ? 'reassessed' : 'studied' };
}
