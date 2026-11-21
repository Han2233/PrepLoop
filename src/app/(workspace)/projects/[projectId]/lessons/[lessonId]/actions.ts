'use server';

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
