import { chooseNextStep, type NextStep } from '../domain/next-step';
import { pendingActionsByReview } from './action-plans';
import { continueBySkill, projectLessons } from './classroom';
import type { ServiceContext } from './context';
import { listInterviews } from './interviews';

type Sessions = Awaited<ReturnType<typeof listInterviews>>;
type Courses = Awaited<ReturnType<typeof projectLessons>>;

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
  const reviewed = sessions.find((s) => s.source !== 'retake' && s.reviewId);
  const lastRead = [...continueBySkill(courses).values()].sort((a, b) => +b.at - +a.at)[0];
  return chooseNextStep({
    ...(active && {
      activeInterview: { id: active.id, source: active.source === 'retake' ? 'retake' : 'mock' },
    }),
    ...(lastRead && {
      lastLesson: {
        lessonId: lastRead.lessonId,
        title: courses.find((c) => c.id === lastRead.lessonId)?.title ?? '短课',
        position: lastRead.position,
        readAt: lastRead.at,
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
  const actions = projectIds.length ? await pendingActionsByReview(ctx) : [];
  return new Map(
    await Promise.all(
      projectIds.map(async (id) => {
        const [sessions, courses] = await Promise.all([
          listInterviews(ctx, id),
          projectLessons(ctx, id),
        ]);
        const latest = sessions.find((s) => s.source !== 'upload');
        return [
          id,
          {
            step: projectNextStep(sessions, courses),
            latest: latest
              ? {
                  retake: latest.source === 'retake',
                  startedAt: latest.startedAt,
                  state: latest.reviewId
                    ? ('reviewed' as const)
                    : latest.status === 'completed'
                      ? ('reviewing' as const)
                      : latest.status === 'abandoned'
                        ? ('ended' as const)
                        : ('active' as const),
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
