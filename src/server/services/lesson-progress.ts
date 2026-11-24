import { and, eq, sql } from 'drizzle-orm';
import type { CourseTarget } from '../../lib/classroom';
import { practiceChapter, storedStepIds } from '../../lib/lesson-progress';
import { projectScope } from '../db/repositories/projects';
import { lessonProgress, lessons, projects } from '../db/schema';
import { AppError } from '../errors';
import type { ServiceContext } from './context';

/** The lesson's step ids, read straight from its content so a step change stays cheap. */
export const lessonStepIds = sql<unknown>`jsonb_path_query_array(${lessons.content}, '$.steps[*].id')`;

/**
 * Saves the step the learner is on in one of their lessons (O1-26). It only overwrites the current
 * position: it is not learning evidence and never touches skill observations.
 */
export async function recordLessonProgress(
  ctx: ServiceContext,
  target: CourseTarget,
  stepId: string,
) {
  const [row] = await ctx.db
    .select({ stepIds: lessonStepIds })
    .from(lessons)
    .innerJoin(
      projects,
      and(eq(projects.id, lessons.projectId), eq(projects.ownerId, lessons.ownerId)),
    )
    .where(and(projectScope(ctx.ownerId, target.projectId), eq(lessons.id, target.lessonId)));
  if (!row) throw new AppError('not_found');
  if (stepId !== practiceChapter && !storedStepIds.parse(row.stepIds).includes(stepId))
    throw new AppError('validation');
  await ctx.db
    .insert(lessonProgress)
    .values({ ownerId: ctx.ownerId, lessonId: target.lessonId, stepId })
    .onConflictDoUpdate({
      target: [lessonProgress.ownerId, lessonProgress.lessonId],
      set: { stepId, updatedAt: sql`now()` },
    });
}
