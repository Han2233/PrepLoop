import { randomUUID } from 'node:crypto';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import type { CourseTarget, LinkedPracticeTarget } from '../../lib/classroom';
import { practiceSchema } from '../../lib/lesson';
import { generateExtraPractice, extraPracticeCalls } from '../agents/tutor/extra-practice';
import { readDeepSeekKeySuffix } from '../db/repositories/deepseek-keys';
import { interviewSettings, lessonPractice } from '../db/schema';
import { practiceDigest, practiceIntent, recallTask } from '../domain/lesson-recall';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { readLesson } from './lessons';
import { personalSkillUnavailable } from './project-role';

type Course = NonNullable<Awaited<ReturnType<typeof readLesson>>>;
const variant = z.strictObject({
  item: practiceSchema.refine((item) => item.kind === 'single_choice'),
  calls: extraPracticeCalls,
});
const reason = z.enum([
  'unavailable',
  'not_distinct',
  'ambiguous',
  'out_of_scope',
  'explanation',
  'answer_conflict',
  'interrupted',
]);
const deadlineMs = 180_000;
const leaseMs = deadlineMs + 15_000;
const expired = () => new Date(Date.now() - leaseMs);
const primary = [lessonPractice.ownerId, lessonPractice.lessonId];
function scoped(ownerId: string, lessonId: string) {
  return and(eq(lessonPractice.ownerId, ownerId), eq(lessonPractice.lessonId, lessonId));
}

export async function readLessonPractice(ctx: ServiceContext, course: Course) {
  if (course.ownerId !== ctx.ownerId) throw new AppError('not_found');
  const [[account], [record], key] = await Promise.all([
    ctx.db
      .select({
        enabled: interviewSettings.lessonPracticeEnabled,
        chosen: interviewSettings.lessonPracticeChosen,
      })
      .from(interviewSettings)
      .where(eq(interviewSettings.ownerId, ctx.ownerId)),
    ctx.db.select().from(lessonPractice).where(scoped(ctx.ownerId, course.id)),
    readDeepSeekKeySuffix(ctx),
  ]);
  const digest = practiceDigest(course);
  const stale = record && record.digest !== digest;
  const checked = !stale && record?.variant ? variant.safeParse(record.variant) : undefined;
  const rejected = reason.safeParse(record?.reason);
  const expiredLease = record?.startedAt && record.startedAt < expired();
  return {
    intent: practiceIntent(
      record?.enabled ?? null,
      account?.chosen || account?.enabled ? account.enabled : null,
    ),
    digest,
    stale: !!stale,
    invalidVariant: checked?.success === false,
    pending: !!record?.requestId && !expiredLease,
    item: checked?.success ? checked.data.item : undefined,
    reason: expiredLease ? ('interrupted' as const) : rejected.success ? rejected.data : undefined,
    hasKey: !!key,
  };
}

async function currentCourse(ctx: ServiceContext, target: CourseTarget) {
  const course = await readLesson(ctx, target.projectId, target.lessonId);
  if (!course) throw new AppError('not_found');
  return course;
}

export async function setLessonChoice(
  ctx: ServiceContext,
  target: CourseTarget,
  enabled: boolean | null,
) {
  const course = await currentCourse(ctx, target);
  const digest = practiceDigest(course);
  const rows = await ctx.db
    .insert(lessonPractice)
    .values({
      ownerId: ctx.ownerId,
      lessonId: course.id,
      digest,
      enabled,
    })
    .onConflictDoUpdate({
      target: primary,
      set: { enabled },
      setWhere: eq(lessonPractice.digest, digest),
    })
    .returning({ id: lessonPractice.lessonId });
  if (!rows.length) throw new AppError('conflict');
}

export async function requireLinkedCourse(ctx: ServiceContext, target: LinkedPracticeTarget) {
  const course = await currentCourse(ctx, target);
  if (practiceDigest(course) !== target.digest) throw new AppError('conflict');
  const task = recallTask(
    course,
    await personalSkillUnavailable(ctx, target.projectId, course.skillId),
  );
  if (!task.prompt) throw new AppError('validation');
  return { course, task };
}

// A database lease covers retries and concurrent browser tabs. Never hold a transaction while
// waiting on the provider. An expired/lost lease cannot overwrite a newer result.
export async function prepareVariant(
  ctx: ServiceContext,
  target: LinkedPracticeTarget,
  generate = generateExtraPractice,
) {
  const { course } = await requireLinkedCourse(ctx, target);
  if (course.content.practice.length || course.content.steps.some((s) => s.check))
    throw new AppError('validation');
  const current = await readLessonPractice(ctx, course);
  if (current.stale || current.invalidVariant) throw new AppError('conflict');
  if (current.item) return;
  if (!current.hasKey) throw new AppError('deepseek_key_required');
  const { lessonId, digest } = target;
  const ownerId = ctx.ownerId;
  const requestId = randomUUID();
  const lease = { requestId, startedAt: new Date(), reason: null };
  const [acquired] = await ctx.db
    .insert(lessonPractice)
    .values({ ownerId, lessonId, digest, ...lease })
    .onConflictDoUpdate({
      target: primary,
      set: lease,
      setWhere: and(
        eq(lessonPractice.digest, digest),
        isNull(lessonPractice.variant),
        or(isNull(lessonPractice.requestId), lt(lessonPractice.startedAt, expired())),
      ),
    })
    .returning({ id: lessonPractice.lessonId });
  if (!acquired) throw new AppError('conflict');
  const scope = and(
    scoped(ownerId, lessonId),
    eq(lessonPractice.digest, digest),
    eq(lessonPractice.requestId, requestId),
    isNull(lessonPractice.variant),
  );
  const release = { requestId: null, startedAt: null };
  const signal = AbortSignal.timeout(deadlineMs);
  try {
    const result = await generate(
      course.content,
      {
        ...ctx,
        expectedLessonProvider: 'deepseek',
        related: { type: 'lesson_practice', id: requestId },
      },
      signal,
    );
    signal.throwIfAborted();
    await requireLinkedCourse(ctx, target);
    const outcome =
      'reason' in result
        ? { reason: reason.parse(result.reason) }
        : { variant: variant.parse(result) };
    const [saved] = await ctx.db
      .update(lessonPractice)
      .set({ ...release, ...outcome })
      .where(scope)
      .returning({ id: lessonPractice.lessonId });
    if (!saved) throw new AppError('conflict');
  } catch (error) {
    await ctx.db
      .update(lessonPractice)
      .set({ ...release, reason: 'interrupted' })
      .where(scope);
    throw error;
  }
}
