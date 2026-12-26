'use server';
import { cancelReviewAdvance } from '@/server/services/review-advance';
import { retryReview } from '@/server/services/reviews';
import { startRetake } from '@/server/services/retakes';
import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { interviewAnswer, interviewIds, interviewPath, interviewSeq } from '@/lib/interviews';
import { sessionOptionsSchema, type SessionOptions } from '@/lib/interview-session';
import { skillIdSchema } from '@/server/content/role-config';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import {
  startInterview,
  submitInterviewAnswer,
  finishInterview,
  interviewView,
  retryInterview,
  revealInterviewHint,
  skipInterviewQuestion,
} from '@/server/services/interviews';

export async function beginRetake(
  projectId: string,
  reviewId: string,
  qaItemId: string,
  attemptId: string,
) {
  const ctx = await requireOwner();
  if (!z.array(z.uuid()).safeParse([projectId, reviewId, qaItemId, attemptId]).success) notFound();
  try {
    await startRetake(ctx, projectId, reviewId, qaItemId, attemptId);
  } catch (error) {
    throwActionError(error);
  }
  revalidatePath('/projects/' + projectId, 'layout');
  redirect(interviewPath(projectId, attemptId));
}

function checkIds(projectId: string, interviewId: string) {
  if (!interviewIds.safeParse({ projectId, interviewId }).success) notFound();
}
function throwActionError(error: unknown): never {
  if (publicError(error).status === 404) notFound();
  throw error;
}
function answerError(error: unknown) {
  const { status, message } = publicError(error);
  if (status === 404) notFound();
  return message;
}
export async function begin(projectId: string, id: string) {
  return launch(projectId, id, {});
}

export async function beginSession(projectId: string, id: string, form: FormData) {
  const time = form.get('minutes');
  const parsed = sessionOptionsSchema.safeParse({
    round: form.get('round'),
    minutes: time === null || time === '' ? undefined : Number(time),
    areaId: form.get('areaId') || undefined,
    intent: form.get('intent') || undefined,
  });
  if (!parsed.success) notFound();
  return launch(projectId, id, {
    session: parsed.data,
    advanceReview: form.get('advanceReview') === 'on',
  });
}

export async function stopAdvance(projectId: string, id: string) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  await cancelReviewAdvance(ctx, projectId, id);
  revalidatePath(interviewPath(projectId, id));
}

export async function beginQuick(projectId: string, id: string, skillId?: string) {
  if (!skillIdSchema.optional().safeParse(skillId).success) notFound();
  return launch(projectId, id, { quick: true, skillId });
}

async function launch(
  projectId: string,
  id: string,
  options: { quick?: boolean; skillId?: string; session?: SessionOptions; advanceReview?: boolean },
) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  try {
    await startInterview(ctx, projectId, id, options);
  } catch (error) {
    if (publicError(error).code === 'internet_role_required')
      redirect('/projects/' + projectId + '/interviews?notice=internet-role');
    throwActionError(error);
  }
  revalidatePath('/projects/' + projectId, 'layout');
  revalidatePath('/interviews');
  redirect(interviewPath(projectId, id));
}
export async function answer(
  projectId: string,
  id: string,
  seq: number,
  _previous: string,
  form: FormData,
) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  const text = interviewAnswer.safeParse(form.get('answer'));
  if (!text.success || !interviewSeq.safeParse(seq).success) return '请输入 1 到 8000 字的回答。';
  try {
    const clip = z
      .uuid()
      .optional()
      .safeParse(form.get('clipId') || undefined);
    if (!clip.success) return '录音信息无效，请重新录制。';
    const finish = z.literal('yes').nullable().safeParse(form.get('finish'));
    if (!finish.success) return '请确认是否结束本场面试。';
    await submitInterviewAnswer(
      ctx,
      projectId,
      id,
      seq,
      text.data,
      clip.data,
      finish.data === 'yes',
    );
  } catch (error) {
    return answerError(error);
  }
  revalidatePath('/projects/' + projectId, 'layout');
  revalidatePath('/interviews');
  return '';
}
export async function showPracticeHint(projectId: string, id: string, seq: number, level: 1 | 2) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  if (!interviewSeq.safeParse(seq).success || (level !== 1 && level !== 2)) notFound();
  try {
    await revealInterviewHint(ctx, projectId, id, seq, level);
  } catch (error) {
    return answerError(error);
  }
  revalidatePath(interviewPath(projectId, id));
  return '';
}

export async function skipQuestion(projectId: string, id: string, seq: number) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  if (!interviewSeq.safeParse(seq).success) notFound();
  try {
    await skipInterviewQuestion(ctx, projectId, id, seq);
  } catch (error) {
    return answerError(error);
  }
  revalidatePath('/projects/' + projectId, 'layout');
  revalidatePath('/interviews');
  return '';
}

export async function end(projectId: string, id: string) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  try {
    await finishInterview(ctx, projectId, id);
  } catch (error) {
    throwActionError(error);
  }
  revalidatePath(interviewPath(projectId, id));
  revalidatePath('/projects/' + projectId, 'layout');
  revalidatePath('/interviews');
}
export async function retry(projectId: string, id: string, version: number) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  if (!z.int().positive().safeParse(version).success) notFound();
  try {
    await retryInterview(ctx, projectId, id, version);
  } catch (error) {
    throwActionError(error);
  }
  revalidatePath(interviewPath(projectId, id));
}

export async function retryInterviewReview(projectId: string, id: string) {
  const ctx = await requireOwner();
  checkIds(projectId, id);
  const view = await interviewView(ctx, projectId, id);
  if (!view?.ended || !view.reviewJob) notFound();
  try {
    await retryReview(ctx, projectId, id);
  } catch (error) {
    throwActionError(error);
  }
  revalidatePath(interviewPath(projectId, id));
}
