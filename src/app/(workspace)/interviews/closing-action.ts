'use server';

import { revalidatePath } from 'next/cache';
import { interviewPath } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { closingInput, saveInterviewClosing } from '@/server/services/interview-closing';

export async function finishInterviewClosing(
  projectId: string,
  interviewId: string,
  _previous: string,
  form: FormData,
) {
  const ctx = await requireOwner();
  const input = closingInput.safeParse({
    projectId,
    interviewId,
    question: form.get('intent') === 'skip' ? null : (form.get('question') ?? ''),
  });
  if (!input.success) return '请用 500 字以内写一个问题。';
  try {
    const status = await saveInterviewClosing(ctx, input.data);
    if (status === 'busy') return '面试官正在回答，稍后可刷新查看。';
    if (!status) return '这场面试无法提交反问。';
  } catch {
    return '暂时没能保存。请稍后重试。';
  }
  revalidatePath(interviewPath(projectId, interviewId));
  return '';
}
