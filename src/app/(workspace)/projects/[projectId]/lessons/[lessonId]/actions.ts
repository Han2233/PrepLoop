'use server';

import {
  courseTarget,
  linkedQuestion,
  linkedPracticeTarget,
  type LinkedPracticeTarget,
  type LinkedQuestion,
  practiceSubmission,
  type CourseTarget,
  type PracticeSubmission,
} from '@/lib/classroom';
import { z } from 'zod';
import { setLessonChoice } from '@/server/services/lesson-practice';
import { saveLinkedPractice, savePractice, completeLesson } from '@/server/services/classroom';
import { revalidatePath } from 'next/cache';
import {
  lessonPath,
  lessonResponse,
  lessonStepTarget,
  type LessonStepTarget,
  type StepAnswerResult,
} from '@/lib/lesson';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { saveStepAnswer } from '@/server/services/lesson-workspace';
import { recordLessonProgress } from '@/server/services/lesson-progress';
import { lessonProgressStep } from '@/lib/lesson-progress';

export async function submitLessonAnswer(
  target: LessonStepTarget,
  _state: StepAnswerResult,
  form: FormData,
): Promise<StepAnswerResult> {
  const ctx = await requireOwner();
  const ids = lessonStepTarget.safeParse(target);
  if (!ids.success) return { error: '这道随堂题不存在。' };
  const answer = lessonResponse.safeParse(form.get('answer'));
  if (!answer.success) return { error: '请填写 1 至 4000 字的回答或选择一个选项。' };
  const attempt = z.uuid().safeParse(form.get('attemptId'));
  const previous = z
    .uuid()
    .optional()
    .safeParse(form.get('previousAttemptId') ?? undefined);
  if (!attempt.success || !previous.success) return { error: '本次提交无效，请重试。' };
  try {
    const saved = await saveStepAnswer(ctx, ids.data, answer.data, attempt.data, previous.data);
    revalidatePath(lessonPath(target.projectId, target.lessonId));
    return { saved };
  } catch (error) {
    return { error: publicError(error).message };
  }
}

export async function practiceAction(target: CourseTarget, submission: PracticeSubmission) {
  const ctx = await requireOwner();
  const ids = courseTarget.safeParse(target);
  const input = practiceSubmission.safeParse(submission);
  if (!ids.success || !input.success) return { error: '请检查题目和回答。' };
  try {
    await savePractice(ctx, ids.data, input.data);
    revalidatePath(lessonPath(ids.data.projectId, ids.data.lessonId));
    revalidatePath('/projects/' + ids.data.projectId);
    return { saved: true };
  } catch (error) {
    return { error: publicError(error).message };
  }
}

export async function completeAction(target: CourseTarget) {
  const ctx = await requireOwner();
  const ids = courseTarget.safeParse(target);
  if (!ids.success) return { error: '课程不存在。' };
  try {
    await completeLesson(ctx, ids.data);
    revalidatePath(lessonPath(ids.data.projectId, ids.data.lessonId));
    revalidatePath('/projects/' + ids.data.projectId);
    revalidatePath('/learning');
    return { saved: true };
  } catch (error) {
    return { error: publicError(error).message };
  }
}

/**
 * Remembers the step the learner is on (O1-26). Fire and forget: a failed save never interrupts
 * the lesson, and nothing is revalidated because no page shows the change until it is reopened.
 */
export async function progressAction(target: CourseTarget, stepId: string) {
  const ctx = await requireOwner();
  const ids = courseTarget.safeParse(target);
  const step = lessonProgressStep.safeParse(stepId);
  if (!ids.success || !step.success) return { error: '课程不存在。' };
  try {
    await recordLessonProgress(ctx, ids.data, step.data);
    return { saved: true };
  } catch (error) {
    return { error: publicError(error).message };
  }
}

export async function lessonChoiceAction(
  target: CourseTarget,
  _state: { error?: string },
  form: FormData,
) {
  const ctx = await requireOwner();
  const ids = courseTarget.safeParse(target);
  const choice = z.enum(['on', 'off', 'inherit']).safeParse(form.get('practice'));
  if (!ids.success || !choice.success) return { error: '请重新选择本课练习方式。' };
  try {
    await setLessonChoice(ctx, ids.data, choice.data === 'inherit' ? null : choice.data === 'on');
    revalidatePath(lessonPath(ids.data.projectId, ids.data.lessonId));
    return {};
  } catch (error) {
    return { error: publicError(error).message };
  }
}

export async function linkedPracticeAction(
  target: LinkedPracticeTarget,
  kind: LinkedQuestion,
  submission: PracticeSubmission,
) {
  const ctx = await requireOwner();
  const ids = linkedPracticeTarget.safeParse(target);
  const mode = linkedQuestion.safeParse(kind);
  const input = practiceSubmission.safeParse(submission);
  if (!ids.success || !input.success || !mode.success) return { error: '请检查题目和回答。' };
  try {
    await saveLinkedPractice(ctx, ids.data, mode.data, input.data);
    revalidatePath(lessonPath(ids.data.projectId, ids.data.lessonId));
    revalidatePath('/projects/' + ids.data.projectId);
    return { saved: true };
  } catch (error) {
    return { error: publicError(error).message };
  }
}
