import { z } from 'zod';
export const recordingIds = z.object({ projectId: z.uuid(), interviewId: z.uuid() });
export function recordingPath(projectId: string, interviewId: string) {
  return '/projects/' + projectId + '/recordings/' + interviewId;
}
export function uploadRecordingPath(projectId: string) {
  return recordingPath(projectId, 'new');
}
export const recordingTypes = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  flac: 'audio/flac',
} as const;
