'use server';

import { interviewIds, interviewSeq } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { acknowledgeQuestionPresentation } from '@/server/services/interview-presentation';

export async function acknowledgeInterviewQuestion(
  projectId: string,
  interviewId: string,
  seq: number,
) {
  const ctx = await requireOwner();
  const input = interviewIds
    .extend({ seq: interviewSeq })
    .safeParse({ projectId, interviewId, seq });
  return input.success ? acknowledgeQuestionPresentation(ctx, input.data) : null;
}
