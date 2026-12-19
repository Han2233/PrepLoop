import { sessionProgress } from '../../lib/session-progress';
import { chooseNextStep, type NextStep } from '../domain/next-step';
import { pendingActionsByReview } from './action-plans';
import { latestUnfinishedLesson, projectLessons, lessonGenerationList } from './classroom';
import type { ServiceContext } from './context';
import { listInterviews } from './interviews';

type Sessions = Awaited<ReturnType<typeof listInterviews>>;
type Courses = Awaited<ReturnType<typeof projectLessons>>;

export function recentPractice(sessions: Sessions) {
  return [...sessions].sort((a, b) => +(b.endedAt ?? b.startedAt) - +(a.endedAt ?? a.startedAt));
}

/** A project's interview still waiting for answers, if any. */
export function activeInterview(sessions: Sessions) {
  return sessions.find(
    (row) => row.source !== 'upload' && row.status !== 'completed' && row.status !== 'abandoned',
  );
}

/**
 * The next step from a project's interviews and lesson readings (O1-22), shared by the project
 * page and the project list (O1-19).
 */
export function projectNextStep(sessions: Sessions, courses: Courses): NextStep {
  const active = activeInterview(sessions);
  const lastRead = latestUnfinishedLesson(courses);
  const latest = recentPractice(sessions)[0];
  const lastSubmission = latest?.endedAt ?? latest?.startedAt;
  const progress = latest && sessionProgress(latest);
  const reviewed = progress?.state === 'reviewed' ? latest : undefined;
  const completed = courses
    .filter((c) => c.completedAt && (!lastSubmission || c.completedAt >= lastSubmission))
    .sort((a, b) => +b.completedAt! - +a.completedAt!)[0];
  const reading = lastRead && (!lastSubmission || lastRead.at >= lastSubmission) ? lastRead : null;
  const task =
    !completed &&
    !reading &&
    progress &&
    progress.state !== 'active' &&
    progress.state !== 'ended' &&
    progress.state !== 'reviewed' &&
    latest
      ? {
          kind: 'session_task' as const,
          state: progress.state,
          interviewId: latest.id,
          uploaded: latest.source === 'upload',
          label: progress.label,
          pending: progress.pending,
        }
      : undefined;
  return chooseNextStep({
    task,
    ...(active && {
      activeInterview: { id: active.id, source: active.source === 'retake' ? 'retake' : 'mock' },
    }),
    ...(completed?.completedAt && {
      completedLesson: {
        lessonId: completed.id,
        title: completed.title,
        completedAt: completed.completedAt,
      },
    }),
    ...(reading && {
      lastLesson: {
        lessonId: reading.lessonId,
        title: reading.title,
        position: reading.position,
        readAt: reading.at,
      },
    }),
    ...(reviewed?.reviewId && {
      latestReview: { reviewId: reviewed.reviewId, interviewAt: reviewed.startedAt },
    }),
  });
}

/**
 * What the project list shows for each project (O1-19): its next step, its latest interview and
 * how many follow-up actions from the newest reviews are still open.
 */
export async function projectListContext(ctx: ServiceContext, projectIds: readonly string[]) {
  const [actions, tasks, allSessions] = projectIds.length
    ? await Promise.all([
        pendingActionsByReview(ctx),
        lessonGenerationList(ctx),
        listInterviews(ctx),
      ])
    : [[], [], []];
  return new Map(
    await Promise.all(
      projectIds.map(async (id) => {
        const sessions = allSessions.filter((s) => s.projectId === id);
        const courses = await projectLessons(ctx, id);
        const latest = recentPractice(sessions)[0];
        const lessonTask = tasks.find((t) => t.projectId === id);
        const refreshing =
          sessions.some((s) => sessionProgress(s).pending) ||
          tasks.some(
            (t) => t.projectId === id && (t.status === 'queued' || t.status === 'running'),
          );
        return [
          id,
          {
            step: projectNextStep(sessions, courses),
            ...(refreshing && { refreshing: true }),
            ...(lessonTask && { lessonTask: lessonTask.status }),
            latest: latest
              ? {
                  retake: latest.source === 'retake',
                  startedAt: latest.startedAt,
                  uploaded: latest.source === 'upload',
                  state: sessionProgress(latest).state,
                  label: sessionProgress(latest).label,
                }
              : null,
            pending: actions
              .filter((a) => a.projectId === id)
              .reduce((sum, a) => sum + a.items.length, 0),
          },
        ] as const;
      }),
    ),
  );
}
export type ProjectListContext = NonNullable<
  ReturnType<Awaited<ReturnType<typeof projectListContext>>['get']>
>;
