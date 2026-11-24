import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  classroomCitationNumbers,
  chatQuestion,
  chatReply,
  practiceSubmission,
  type ChatEvent,
  type ChatQuestion,
  type CourseTarget,
  type PracticeSubmission,
  type PracticeAttempt,
} from '../../lib/classroom';
import { courseSources, practiceFeedback, tutorReply } from '../agents/tutor/classroom';
import { projectScope } from '../db/repositories/projects';
import { lessonPosition, storedStepIds, type LessonPosition } from '../../lib/lesson-progress';
import {
  lessonStepAnswers,
  lessonMessages,
  lessonProgress,
  lessons,
  practiceAttempts,
  projects,
  skillObservations,
} from '../db/schema';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { requireAccountModelAccess } from './deepseek-keys';
import { lessonStepIds } from './lesson-progress';
import { readLesson } from './lessons';

async function requireCourse(ctx: ServiceContext, target: CourseTarget) {
  const course = await readLesson(ctx, target.projectId, target.lessonId);
  if (!course) throw new AppError('not_found');
  return course;
}

const messageFields = {
  turnId: lessonMessages.turnId,
  role: lessonMessages.role,
  stepId: lessonMessages.stepId,
  content: lessonMessages.content,
  citedPassageIds: lessonMessages.citedPassageIds,
};
const attemptFields = {
  attemptId: practiceAttempts.attemptId,
  itemIndex: practiceAttempts.itemIndex,
  stepId: practiceAttempts.stepId,
  previousAttemptId: practiceAttempts.previousAttemptId,
  retrySuggested: practiceAttempts.retrySuggested,
  response: practiceAttempts.response,
  isCorrect: practiceAttempts.isCorrect,
  feedback: practiceAttempts.feedback,
};
function completionScope(ownerId: string, target: CourseTarget) {
  return and(
    eq(skillObservations.ownerId, ownerId),
    eq(skillObservations.projectId, target.projectId),
    eq(skillObservations.kind, 'lesson_completed'),
    eq(skillObservations.sourceType, 'lesson'),
    eq(skillObservations.sourceId, target.lessonId),
  );
}
async function messages(ctx: ServiceContext, lessonId: string, limit?: number) {
  const query = ctx.db
    .select(messageFields)
    .from(lessonMessages)
    .where(and(eq(lessonMessages.ownerId, ctx.ownerId), eq(lessonMessages.lessonId, lessonId)))
    .orderBy(desc(lessonMessages.createdAt), desc(lessonMessages.turnId), lessonMessages.role);
  return (await (limit ? query.limit(limit) : query)).reverse();
}

// The workspace already verified the course belongs to this owner and active project.
export async function classroomRecords(
  ctx: ServiceContext,
  course: NonNullable<Awaited<ReturnType<typeof readLesson>>>,
) {
  const target = { projectId: course.projectId, lessonId: course.id };
  const [chat, attempts, completion] = await Promise.all([
    messages(ctx, course.id),
    ctx.db
      .select(attemptFields)
      .from(practiceAttempts)
      .where(
        and(eq(practiceAttempts.ownerId, ctx.ownerId), eq(practiceAttempts.lessonId, course.id)),
      )
      .orderBy(desc(practiceAttempts.createdAt), desc(practiceAttempts.attemptId)),
    ctx.db
      .select({ id: skillObservations.id })
      .from(skillObservations)
      .where(completionScope(ctx.ownerId, target))
      .limit(1),
  ]);
  const stepAttempts: Record<string, PracticeAttempt[]> = Object.create(null);
  for (const attempt of attempts) {
    if (attempt.stepId !== null) (stepAttempts[attempt.stepId] ??= []).push(attempt);
  }
  return {
    chat,
    attempts: attempts.filter((attempt) => attempt.stepId === null),
    stepAttempts,
    completed: completion.length > 0,
  };
}

/** The project's lessons, newest first, with where the learner is in each (O1-26). */
export async function projectLessons(ctx: ServiceContext, projectId: string) {
  const rows = await ctx.db
    .select({
      id: lessons.id,
      skillId: lessons.skillId,
      title: sql<string>`${lessons.content}->>'title'`,
      stepIds: lessonStepIds,
      progressStep: lessonProgress.stepId,
      progressAt: lessonProgress.updatedAt,
      questions: ctx.db.$count(
        lessonMessages,
        and(
          eq(lessonMessages.ownerId, ctx.ownerId),
          eq(lessonMessages.lessonId, lessons.id),
          eq(lessonMessages.role, 'user'),
        ),
      ),
      attempts: ctx.db.$count(
        practiceAttempts,
        and(
          eq(practiceAttempts.ownerId, ctx.ownerId),
          eq(practiceAttempts.lessonId, lessons.id),
          isNull(practiceAttempts.stepId),
        ),
      ),
    })
    .from(lessons)
    .innerJoin(
      projects,
      and(eq(projects.id, lessons.projectId), eq(projects.ownerId, lessons.ownerId)),
    )
    .leftJoin(
      lessonProgress,
      and(eq(lessonProgress.ownerId, lessons.ownerId), eq(lessonProgress.lessonId, lessons.id)),
    )
    .where(projectScope(ctx.ownerId, projectId))
    .orderBy(desc(lessons.createdAt), lessons.id);
  return rows.map(({ stepIds, progressStep, ...row }) => ({
    ...row,
    position: lessonPosition(storedStepIds.parse(stepIds), progressStep),
  }));
}

/**
 * For each skill, the lesson the learner last read and where they are in it: what "继续短课"
 * opens on the project page.
 */
export function continueBySkill(courses: Awaited<ReturnType<typeof projectLessons>>) {
  const latest = new Map<string, { lessonId: string; position: LessonPosition; at: Date }>();
  for (const course of courses) {
    if (!course.position || !course.progressAt) continue;
    const seen = latest.get(course.skillId);
    if (!seen || course.progressAt > seen.at)
      latest.set(course.skillId, {
        lessonId: course.id,
        position: course.position,
        at: course.progressAt,
      });
  }
  return latest;
}

export async function completeLesson(ctx: ServiceContext, target: CourseTarget) {
  const course = await requireCourse(ctx, target);
  await ctx.db
    .insert(skillObservations)
    .values({
      ownerId: ctx.ownerId,
      projectId: target.projectId,
      skillId: course.skillId,
      kind: 'lesson_completed',
      sourceType: 'lesson',
      sourceId: course.id,
      summary: '完成短课《' + course.content.title + '》。',
    })
    .onConflictDoNothing();
}

export async function savePractice(
  ctx: ServiceContext,
  target: CourseTarget,
  submission: PracticeSubmission,
) {
  const course = await requireCourse(ctx, target);
  const input = practiceSubmission.safeParse(submission);
  if (!input.success) throw new AppError('validation');
  return saveCourseAttempt(ctx, course, input.data, null);
}

// The course was read through the current owner and project before either caller reaches here.
export async function saveCourseAttempt(
  ctx: ServiceContext,
  course: NonNullable<Awaited<ReturnType<typeof readLesson>>>,
  input: PracticeSubmission,
  stepId: string | null,
) {
  if (course.ownerId !== ctx.ownerId) throw new AppError('not_found');
  const { attemptId, itemIndex, response, previousAttemptId } = input;
  const item =
    stepId === null ? course.content.practice[itemIndex] : course.content.steps[itemIndex]?.check;
  if (
    !item ||
    (stepId !== null && course.content.steps[itemIndex]?.id !== stepId) ||
    (item.kind === 'single_choice' && !item.options.includes(response))
  )
    throw new AppError('validation');
  const scope = (id: string) =>
    and(
      eq(practiceAttempts.ownerId, ctx.ownerId),
      eq(practiceAttempts.lessonId, course.id),
      eq(practiceAttempts.attemptId, id),
    );
  async function existing() {
    const [row] = await ctx.db.select(attemptFields).from(practiceAttempts).where(scope(attemptId));
    if (
      row &&
      (row.stepId !== stepId ||
        row.itemIndex !== itemIndex ||
        row.response !== response ||
        row.previousAttemptId !== (previousAttemptId ?? null))
    )
      throw new AppError('conflict');
    return row;
  }
  const stored = await existing();
  if (stored) return stored;
  const [previous] = previousAttemptId
    ? await ctx.db.select(attemptFields).from(practiceAttempts).where(scope(previousAttemptId))
    : [];
  // The retry must refer to a hint the server actually gave for this learner and question.
  if (
    previousAttemptId &&
    (!previous ||
      !previous.retrySuggested ||
      previous.itemIndex !== itemIndex ||
      previous.stepId !== stepId ||
      previous.response === response)
  )
    throw new AppError('validation');
  const result = await practiceFeedback(
    { ...ctx, related: { type: 'practice_attempt', id: attemptId } },
    course,
    item,
    response,
    previous && { response: previous.response, feedback: previous.feedback },
  );
  const row = await ctx.db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(practiceAttempts)
      .values({
        ownerId: ctx.ownerId,
        lessonId: course.id,
        stepId,
        itemIndex,
        attemptId,
        previousAttemptId,
        response,
        ...result,
      })
      .onConflictDoNothing()
      .returning(attemptFields);
    if (saved && stepId !== null)
      await tx
        .insert(lessonStepAnswers)
        .values({ ownerId: ctx.ownerId, lessonId: course.id, stepId, response })
        .onConflictDoUpdate({
          target: [lessonStepAnswers.ownerId, lessonStepAnswers.lessonId, lessonStepAnswers.stepId],
          set: { response },
        });
    return saved;
  });
  const saved = row ?? (await existing());
  if (!saved) throw new AppError('conflict');
  return saved;
}

export async function askInClass(
  ctx: ServiceContext,
  target: CourseTarget,
  submission: ChatQuestion,
  signal?: AbortSignal,
  reply = tutorReply,
) {
  const course = await requireCourse(ctx, target);
  const parsed = chatQuestion.safeParse(submission);
  if (!parsed.success) throw new AppError('validation');
  const input = parsed.data;
  if (input.stepId !== 'practice' && !course.content.steps.some((s) => s.id === input.stepId))
    throw new AppError('not_found');
  const { turnId, stepId, question } = input;
  const scope = and(
    eq(lessonMessages.ownerId, ctx.ownerId),
    eq(lessonMessages.lessonId, course.id),
    eq(lessonMessages.turnId, turnId),
  );
  async function savedReply(): Promise<ChatEvent | undefined> {
    const rows = await ctx.db.select(messageFields).from(lessonMessages).where(scope);
    if (!rows.length) return;
    const asked = rows.find((r) => r.role === 'user'),
      answered = rows.find((r) => r.role === 'assistant');
    if (asked?.stepId !== stepId || asked.content !== question || !answered)
      throw new AppError('conflict');
    return { kind: 'saved', text: answered.content, citedPassageIds: answered.citedPassageIds };
  }
  const previous = await savedReply();
  if (previous)
    return new ReadableStream<ChatEvent>({
      start(controller) {
        controller.enqueue(previous);
        controller.close();
      },
    });
  await requireAccountModelAccess(ctx);
  const history = await messages(ctx, course.id, 12);
  const stream = await reply(
    { ...ctx, related: { type: 'lesson_turn', id: turnId } },
    course,
    history,
    input,
    signal,
  );
  let fullText = '';
  return stream.pipeThrough(
    new TransformStream<string, ChatEvent>({
      transform(text, controller) {
        signal?.throwIfAborted();
        fullText += text;
        if (fullText.length > 10000) throw new AppError('provider_error');
        controller.enqueue({ kind: 'delta', text });
      },
      async flush(controller) {
        signal?.throwIfAborted();
        const text = chatReply.parse(fullText);
        const sources = courseSources(course);
        const citedPassageIds = [
          ...new Set(
            classroomCitationNumbers(text).map((number) => {
              const source = sources.find((s) => String(s.number) === number);
              if (!source) throw new AppError('provider_error');
              return source.passageId;
            }),
          ),
        ];
        const shared = { ownerId: ctx.ownerId, lessonId: course.id, turnId, stepId };
        const inserted = await ctx.db
          .insert(lessonMessages)
          .values([
            { ...shared, role: 'user', content: question, citedPassageIds: [] },
            { ...shared, role: 'assistant', content: text, citedPassageIds },
          ])
          .onConflictDoNothing()
          .returning({ role: lessonMessages.role });
        const result = inserted.length
          ? { kind: 'saved' as const, text, citedPassageIds }
          : await savedReply();
        if (!result) throw new AppError('conflict');
        controller.enqueue(result);
      },
    }),
    { signal },
  );
}
