import type { SessionState } from '../../lib/session-progress';
import type { LessonPosition } from '../../lib/lesson-progress';

/** What the project page can point to next, decided from saved records only (O1-22). */
export type SessionTask = {
  kind: 'session_task';
  interviewId: string;
  state: Exclude<SessionState, 'active' | 'ended' | 'reviewed'>;
  uploaded: boolean;
  label: string;
  pending: boolean;
};
export type NextStep =
  | SessionTask
  | { kind: 'continue_interview'; interviewId: string; retake: boolean }
  | { kind: 'continue_lesson'; lessonId: string; title: string; position: LessonPosition }
  | { kind: 'practice_lesson'; lessonId: string; title: string }
  | { kind: 'view_review'; reviewId: string; interviewAt: Date }
  | { kind: 'start_interview' };

export interface NextStepRecords {
  /** An interview that is still waiting for the learner's answers. */
  activeInterview?: { id: string; source: 'mock' | 'retake' };
  task?: SessionTask;
  /** The lesson position the learner saved most recently (O1-26). */
  lastLesson?: { lessonId: string; title: string; position: LessonPosition; readAt: Date };
  completedLesson?: { lessonId: string; title: string; completedAt: Date };
  /** The newest interview that has a completed review. */
  latestReview?: { reviewId: string; interviewAt: Date };
}

/**
 * Picks one next step. An interview in progress is waited on, so it comes first. Otherwise the
 * learner's latest thread wins: a lesson read after the latest reviewed interview continues, while
 * a review newer than any lesson reading is opened first. A later explicit completion leads to practice on that lesson.
 */
export function chooseNextStep(records: NextStepRecords): NextStep {
  const { activeInterview, lastLesson, latestReview } = records;
  if (activeInterview)
    return {
      kind: 'continue_interview',
      interviewId: activeInterview.id,
      retake: activeInterview.source === 'retake',
    };
  if (records.task) return records.task;
  // Course completion is an observation. Reaching the practice tab is just a location.
  const done = records.completedLesson;
  if (
    done &&
    (!lastLesson || done.completedAt >= lastLesson.readAt) &&
    (!latestReview || done.completedAt >= latestReview.interviewAt)
  )
    return { kind: 'practice_lesson', lessonId: done.lessonId, title: done.title };
  const reading = lastLesson;
  if (reading && (!latestReview || reading.readAt >= latestReview.interviewAt))
    return {
      kind: 'continue_lesson',
      lessonId: reading.lessonId,
      title: reading.title,
      position: reading.position,
    };
  if (latestReview) return { kind: 'view_review', ...latestReview };
  return { kind: 'start_interview' };
}
