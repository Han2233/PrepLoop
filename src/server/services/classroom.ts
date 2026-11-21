import { and, desc, eq, sql } from 'drizzle-orm';
import {
  classroomCitationNumbers,
  chatQuestion,
  chatReply,
  practiceSubmission,
  type ChatEvent,
  type ChatQuestion,
  type CourseTarget,
  type PracticeSubmission,
} from '../../lib/classroom';
import { courseSources, practiceFeedback, tutorReply } from '../agents/tutor/classroom';
import { projectScope } from '../db/repositories/projects';
import {
  lessonMessages,
  lessons,
  practiceAttempts,
  projects,
  skillObservations,
} from '../db/schema';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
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
  return { chat, attempts, completed: completion.length > 0 };
}

export async function projectLessons(ctx: ServiceContext, projectId: string) {
  return ctx.db
    .select({
      id: lessons.id,
      title: sql<string>`${lessons.content}->>'title'`,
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
        and(eq(practiceAttempts.ownerId, ctx.ownerId), eq(practiceAttempts.lessonId, lessons.id)),
      ),
    })
    .from(lessons)
    .innerJoin(
      projects,
      and(eq(projects.id, lessons.projectId), eq(projects.ownerId, lessons.ownerId)),
    )
    .where(projectScope(ctx.ownerId, projectId))
    .orderBy(desc(lessons.createdAt), lessons.id);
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
  const { attemptId, itemIndex, response } = input.data;
  const item = course.content.practice[itemIndex];
  if (!item || (item.kind === 'single_choice' && !item.options.includes(response)))
    throw new AppError('validation');
  const scope = and(
    eq(practiceAttempts.ownerId, ctx.ownerId),
    eq(practiceAttempts.lessonId, course.id),
    eq(practiceAttempts.attemptId, attemptId),
  );
  async function existing() {
    const [row] = await ctx.db.select(attemptFields).from(practiceAttempts).where(scope);
    if (row && (row.itemIndex !== itemIndex || row.response !== response))
      throw new AppError('conflict');
    return row;
  }
  const previous = await existing();
  if (previous) return previous;
  const result = await practiceFeedback(
    { ...ctx, related: { type: 'practice_attempt', id: attemptId } },
    course,
    item,
    response,
  );
  const [saved] = await ctx.db
    .insert(practiceAttempts)
    .values({
      ownerId: ctx.ownerId,
      lessonId: course.id,
      attemptId,
      itemIndex,
      response,
      ...result,
    })
    .onConflictDoNothing()
    .returning(attemptFields);
  const row = saved ?? (await existing());
  if (!row) throw new AppError('conflict');
  return row;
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
  const history = await messages(ctx, course.id, 12);
  const stream = reply(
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
