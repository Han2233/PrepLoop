'use server';

import {
  courseTarget,
  practiceSubmission,
  type CourseTarget,
  type PracticeSubmission,
} from '@/lib/classroom';
import { savePractice, completeLesson } from '@/server/services/classroom';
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
  try {
    const saved = await saveStepAnswer(ctx, ids.data, answer.data);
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
    return { saved: true };
  } catch (error) {
    return { error: publicError(error).message };
  }
}
