import { describe, expect, it } from 'vitest';
import {
  buildDemonstratedObservation,
  deriveSkillProgress,
  skillStateBasis,
  type SkillObservation,
} from './skill-status';

const at = (time: number) => new Date(time * 1000);
const utterance = {
  id: '12345678-0000-4000-8000-000000000001',
  revisionId: '12345678-0000-4000-8000-000000000002',
  speakerRole: 'candidate',
  text: '📝两次写入都成功才提交。',
};
const quote = '两次写入都成功才提交';
const evidence = {
  utteranceId: utterance.id,
  revisionId: utterance.revisionId,
  charStart: 2,
  charEnd: 2 + quote.length,
  quote,
};
const review = {
  skillId: 'example.data.transactions',
  verdict: 'keep' as const,
  summary: '说明了提交条件。',
  evidence,
};
const positive: SkillObservation = {
  ...buildDemonstratedObservation(utterance, review)!,
  createdAt: at(1),
};
const deriveSkillStatus = (observations: readonly SkillObservation[]) =>
  deriveSkillProgress(observations).status;
const gap: SkillObservation = {
  kind: 'finding',
  sourceType: 'finding',
  answerEvidence: evidence,
  issueType: 'knowledge_gap',
  verdict: 'keep',
  createdAt: at(2),
};
const lesson: SkillObservation = {
  kind: 'lesson_completed',
  sourceType: 'lesson',
  createdAt: at(3),
};
const retake: SkillObservation = {
  kind: 'retake_reviewed',
  sourceType: 'review',
  answerEvidence: { ...evidence, utteranceId: '12345678-0000-4000-8000-000000000003' },
  answeredAt: at(4),
  createdAt: at(5),
};

describe('evidence-based skill progress', () => {
  it('shows demonstrated with the exact verified quotation and no prior practice or retake', () => {
    expect(deriveSkillProgress([positive])).toEqual({ status: 'demonstrated', answer: evidence });
    expect(deriveSkillStatus([{ ...positive, verdict: 'revise' }])).toBe('demonstrated');
    expect(deriveSkillStatus([positive, lesson, retake])).toBe('demonstrated');
    expect(deriveSkillStatus([positive, gap])).toBe('gap_found');
    expect(deriveSkillStatus([positive, { ...gap, verdict: 'withdraw' }])).toBe('demonstrated');
  });
  it('requires candidate words at the exact revision, turn and range before recording positive evidence', () => {
    expect(
      buildDemonstratedObservation({ ...utterance, speakerRole: 'interviewer' }, review),
    ).toBeNull();
    expect(
      buildDemonstratedObservation({ ...utterance, revisionId: utterance.id }, review),
    ).toBeNull();
    expect(
      buildDemonstratedObservation({ ...utterance, id: utterance.revisionId }, review),
    ).toBeNull();
    expect(
      buildDemonstratedObservation(utterance, {
        ...review,
        evidence: { ...evidence, charStart: 1, charEnd: evidence.charEnd - 1 },
      }),
    ).toBeNull();
    expect(
      buildDemonstratedObservation(utterance, {
        ...review,
        evidence: { ...evidence, quote: '另外一处不存在的原话' },
      }),
    ).toBeNull();
    expect(
      buildDemonstratedObservation(utterance, { ...review, verdict: 'insufficient_evidence' }),
    ).toBeNull();
    expect(deriveSkillStatus([{ ...positive, sourceId: utterance.revisionId }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...positive, answerEvidence: null }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...positive, issueType: 'knowledge_gap' }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...positive, verdict: 'withdraw' }])).toBe('unverified');
  });
  it('selects the latest supported answer independently of input order and ignores later rejected claims', () => {
    const newerEvidence = { ...evidence, charEnd: evidence.charEnd + 1, quote: quote + '。' };
    const newer = { ...positive, createdAt: at(3), answerEvidence: newerEvidence };
    expect(
      deriveSkillProgress([
        newer,
        { ...positive, createdAt: at(4), verdict: 'insufficient_evidence' },
        positive,
      ]),
    ).toEqual({ status: 'demonstrated', answer: newerEvidence });
  });
  it('treats resume and job requirements as preparation evidence', () => {
    expect(deriveSkillStatus([])).toBe('unverified');
    expect(
      deriveSkillStatus([
        { kind: 'resume_claim', createdAt: at(1) },
        { kind: 'jd_requirement', createdAt: at(2) },
      ]),
    ).toBe('unverified');
  });
  it('requires a verified issue and excludes context-only, withdrawn and unverified findings', () => {
    for (const verdict of [null, 'withdraw', 'insufficient_evidence'] as const)
      expect(deriveSkillStatus([{ ...gap, verdict }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...gap, issueType: 'insufficient_context' }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...gap, issueType: null }])).toBe('unverified');
    expect(deriveSkillStatus([{ ...gap, answerEvidence: null }])).toBe('unverified');
    for (const verdict of ['keep', 'revise'] as const)
      expect(deriveSkillStatus([{ ...gap, verdict }])).toBe('gap_found');
  });
  it('requires a lesson after a gap and a new answer reviewed after that lesson', () => {
    expect(deriveSkillStatus([lesson, retake])).toBe('unverified');
    expect(deriveSkillStatus([gap, retake])).toBe('gap_found');
    expect(deriveSkillStatus([gap, { ...lesson, createdAt: at(1) }])).toBe('gap_found');
    expect(deriveSkillStatus([gap, lesson])).toBe('studied');
    expect(deriveSkillStatus([gap, lesson, { ...retake, answerEvidence: null }])).toBe('studied');
    expect(deriveSkillStatus([gap, lesson, { ...retake, answerEvidence: evidence }])).toBe(
      'studied',
    );
    for (const answeredAt of [null, at(1), at(3), at(6)])
      expect(deriveSkillStatus([gap, lesson, { ...retake, answeredAt }])).toBe('studied');
    expect(deriveSkillStatus([retake, lesson, gap])).toBe('reassessed');
  });
  it('points to the record that established the current cycle even when the history is unordered', () => {
    const laterLesson = { ...lesson, createdAt: at(8) };
    const newGap = { ...gap, createdAt: at(7) };
    const history = [laterLesson, retake, gap, positive, lesson, newGap];
    expect(skillStateBasis(history)).toMatchObject({
      progress: { status: 'studied' },
      basis: laterLesson,
    });
    expect(skillStateBasis([retake, lesson, gap, positive]).basis).toBe(retake);
    expect(skillStateBasis([retake, lesson, newGap, gap]).basis).toBe(newGap);
    expect(skillStateBasis([positive]).basis).toBe(positive);
    expect(skillStateBasis([])).toEqual({ progress: { status: 'unverified' }, basis: null });
  });
  it('starts a new cycle at a later verified gap and never uses equal timestamps to prove order', () => {
    const nextGap = { ...gap, createdAt: at(6) };
    expect(deriveSkillStatus([retake, lesson, gap, nextGap])).toBe('gap_found');
    expect(deriveSkillStatus([nextGap, { ...lesson, createdAt: at(6) }])).toBe('gap_found');
    expect(
      deriveSkillStatus([
        nextGap,
        { ...lesson, createdAt: at(7) },
        { ...retake, createdAt: at(10) },
      ]),
    ).toBe('studied');
    expect(
      deriveSkillStatus([
        nextGap,
        { ...lesson, createdAt: at(7) },
        { ...retake, answeredAt: at(8), createdAt: at(10) },
      ]),
    ).toBe('reassessed');
  });
});
