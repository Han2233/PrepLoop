import { z } from 'zod';
import { lessonPath, lessonStepTarget } from './lesson';

/** The chapter id of a lesson's closing practice page, which follows its last step. */
export const practiceChapter = 'practice';

export const lessonProgressStep = lessonStepTarget.shape.stepId;

/** Where the learner is in one lesson, counted from the lesson's own steps (O1-26). */
export type LessonPosition = {
  stepId: string;
  /** 1-based step; the practice page counts as having read every step. */
  step: number;
  total: number;
  finished: boolean;
};

/** The saved position as a step count, or null when it no longer names a step of the lesson. */
export function lessonPosition(
  stepIds: readonly string[],
  stepId: string | null | undefined,
): LessonPosition | null {
  if (!stepId || stepIds.length === 0) return null;
  if (stepId === practiceChapter)
    return { stepId, step: stepIds.length, total: stepIds.length, finished: true };
  const index = stepIds.indexOf(stepId);
  return index < 0 ? null : { stepId, step: index + 1, total: stepIds.length, finished: false };
}

export function positionLabel(position: LessonPosition) {
  return position.finished
    ? '已读完 ' + position.total + ' 步'
    : '第 ' + position.step + ' / ' + position.total + ' 步';
}

/** Opens the lesson at the saved position, on any device. */
export function positionPath(projectId: string, lessonId: string, position: LessonPosition) {
  return (
    lessonPath(projectId, lessonId) +
    '?step=' +
    encodeURIComponent(position.stepId) +
    (position.finished ? '#practice' : '')
  );
}

/** Step ids as stored in lesson content; anything else reads as no steps. */
export const storedStepIds = z.array(z.string()).catch([]);
