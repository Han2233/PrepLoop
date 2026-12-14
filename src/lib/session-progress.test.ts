import { expect, it } from 'vitest';
import { sessionProgress, sessionPath } from './session-progress';

const early = {
  projectId: 'p',
  id: 's',
  source: 'mock',
  status: 'abandoned',
  reviewId: null,
  reviewStatus: 'queued' as const,
};
it('shows a queued review even if the learner ended early, but no review for an empty attempt', () => {
  expect(sessionProgress(early)).toMatchObject({
    state: 'reviewing',
    pending: true,
    label: '复盘排队中',
  });
  expect(sessionProgress({ ...early, reviewStatus: null })).toMatchObject({
    state: 'ended',
    pending: false,
  });
  expect(sessionProgress({ ...early, reviewStatus: 'failed' })).toMatchObject({
    state: 'review_failed',
    pending: false,
  });
  expect(sessionPath(early)).toBe('/projects/p/interviews/s');
});
it('keeps a new transcription or corrected version reachable instead of sending the learner to an old report', () => {
  const upload = { ...early, source: 'upload', reviewId: 'old' };
  expect(
    sessionProgress({ ...upload, reviewStatus: null, transcriptionStatus: 'running' }).label,
  ).toBe('正在转写');
  expect(sessionPath(upload)).toBe('/projects/p/recordings/s');
  expect(sessionPath({ ...upload, reviewStatus: 'succeeded' })).toBe('/projects/p/reviews/old');
  expect(
    sessionProgress({
      ...upload,
      reviewStatus: null,
      reviewId: null,
      transcriptionStatus: 'succeeded',
    }).state,
  ).toBe('proofread');
});
