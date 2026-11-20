import { z } from 'zod';

export const interviewIds = z.strictObject({ projectId: z.uuid(), interviewId: z.uuid() });
export const answerLimit = 8000;
export const interviewAnswer = z
  .string()
  .max(answerLimit)
  .refine((s) => s.trim().length > 0 && !s.includes('\0'));
export const interviewSeq = z.int().positive();
export function interviewPath(projectId: string, interviewId: string) {
  return '/projects/' + projectId + '/interviews/' + interviewId;
}
export function questionLabel(mainIndex: number, followUpIndex: number) {
  return '第 ' + (mainIndex + 1) + ' 题' + (followUpIndex ? ' · 追问 ' + followUpIndex : '');
}
