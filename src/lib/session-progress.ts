import { interviewPath } from './interviews';
import type { JobStatus } from './job-status';
import { recordingPath } from './recordings';
import { reviewPath } from './review-detail';

export type SessionRecord = {
  id: string;
  projectId: string;
  source: string;
  status: string;
  reviewId: string | null;
  reviewStatus?: JobStatus | null;
  transcriptionStatus?: JobStatus | null;
  emptyTranscription?: boolean;
  assistedPractice?: boolean;
};
export const sessionLabels = {
  active: '进行中',
  ended: '已结束 · 未作答',
  reviewing: '正在复盘',
  reviewed: '已复盘',
  review_failed: '复盘未完成',
  transcribing: '正在转写',
  transcription_failed: '转写未完成',
  transcription_empty: '未识别到发言',
  proofread: '待校对转写',
};
export type SessionState = keyof typeof sessionLabels;

function phase(job?: JobStatus | null) {
  if (job === 'queued' || job === 'running') return 'pending';
  if (job === 'failed' || job === 'cancelled') return 'failed';
  return null;
}

/** Ending early describes the conversation, not what happened to the answers. */
export function sessionProgress(row: SessionRecord) {
  let state: SessionState;
  const review = phase(row.reviewStatus);
  const speech = phase(row.transcriptionStatus);
  if (review === 'pending') state = 'reviewing';
  else if (review === 'failed') state = 'review_failed';
  else if (row.source === 'upload' && row.emptyTranscription && !row.reviewId)
    state = 'transcription_empty';
  else if (row.source === 'upload' && speech === 'pending') state = 'transcribing';
  else if (row.source === 'upload' && speech === 'failed') state = 'transcription_failed';
  else if (row.reviewId) state = 'reviewed';
  else if (row.source === 'upload') state = 'proofread';
  else if (row.status === 'completed' || row.status === 'abandoned') state = 'ended';
  else state = 'active';
  const label =
    state === 'reviewing' && row.reviewStatus === 'queued'
      ? '复盘排队中'
      : state === 'transcribing' && row.transcriptionStatus === 'queued'
        ? '转写排队中'
        : state === 'ended' && row.assistedPractice
          ? '已结束 · 看过提示'
          : sessionLabels[state];
  return { state, label, pending: state === 'reviewing' || state === 'transcribing' };
}

export function sessionPath(row: SessionRecord) {
  if (sessionProgress(row).state === 'reviewed' && row.reviewId)
    return reviewPath(row.projectId, row.reviewId);
  return row.source === 'upload'
    ? recordingPath(row.projectId, row.id)
    : interviewPath(row.projectId, row.id);
}
