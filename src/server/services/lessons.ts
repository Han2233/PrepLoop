import { createHash } from 'node:crypto';
import { and, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { lessonSchema, lessonSourceSchema, type LessonSource } from '../../lib/lesson';
import { generationParams } from '../ai/config';
import { lessonPrompt } from '../agents/tutor/prompts';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import { roleForProject } from './project-role';
import { retryFailedJob } from '../db/repositories/jobs';
import { readProject } from '../db/repositories/projects';
import { learningTasks, lessons } from '../db/schema';
import { AppError } from '../errors';
import { prepareLesson } from '../pipelines/lesson';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { reviewDetail } from './review-detail';

export const lessonJobType = 'lesson.generate';
export const lessonJobPayload = z.strictObject({
  projectId: z.uuid(),
  source: lessonSourceSchema,
  basis: z.string().length(64),
});

async function findingInput(
  ctx: ServiceContext,
  projectId: string,
  source: Extract<LessonSource, { kind: 'finding' }>,
) {
  const [report, [task]] = await Promise.all([
    reviewDetail(ctx, projectId, source.reviewId),
    ctx.db
      .select()
      .from(learningTasks)
      .where(
        and(
          eq(learningTasks.ownerId, ctx.ownerId),
          eq(learningTasks.projectId, projectId),
          eq(learningTasks.originFindingId, source.findingId),
          eq(learningTasks.origin, 'finding'),
          eq(learningTasks.activity, 'learn'),
        ),
      ),
  ]);
  const question = report?.questions.find((q) => q.findings.some((f) => f.id === source.findingId));
  const entry = question?.findings.find((f) => f.id === source.findingId);
  if (
    !report ||
    !question ||
    !task ||
    entry?.action?.type !== 'learn' ||
    entry.issueType !== 'knowledge_gap'
  )
    throw new AppError('not_found');
  const quotes = entry.evidence
    .filter((e) => question.answerIds.includes(e.utteranceId))
    .map((e) => e.quote);
  if (!quotes.length) throw new AppError('not_found');
  return {
    skillId: task.skillId,
    taskId: task.id,
    feedback: {
      question: report.speech
        .filter((u) => question.questionIds.includes(u.id))
        .map((u) => u.text)
        .join('\n'),
      claim: entry.claim,
      quotes,
      instruction: task.instruction,
    },
  };
}

export async function resolveLesson(ctx: ServiceContext, projectId: string, source: LessonSource) {
  const project = await readProject(ctx, projectId);
  if (!project) throw new AppError('not_found');
  const origin =
    source.kind === 'finding'
      ? await findingInput(ctx, projectId, source)
      : { skillId: source.skillId, taskId: null, feedback: null };
  const role = await roleForProject(project);
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    origin.skillId,
    origin.feedback,
  );
  if (!input) throw new AppError('not_found');
  const basis = createHash('sha256')
    .update(
      JSON.stringify([
        projectId,
        source,
        role.version,
        role.rubricVersion,
        lessonPrompt.version,
        generationParams('lesson.generate', 'json_object'),
        input.materials,
        input.retrieval,
      ]),
    )
    .digest('hex');
  return { input, basis, taskId: origin.taskId, roleVersion: role.version };
}

export async function requestLesson(ctx: ServiceContext, projectId: string, source: LessonSource) {
  source = lessonSourceSchema.parse(source);
  const { basis } = await resolveLesson(ctx, projectId, source);
  const id = await enqueueJob(ctx, {
    type: lessonJobType,
    idempotencyKey: basis,
    payload: { projectId, source, basis },
    maxAttempts: 2,
  });
  await retryFailedJob(ctx, lessonJobType, id);
  return id;
}

export async function readLesson(ctx: ServiceContext, projectId: string, id: string) {
  if (!(await readProject(ctx, projectId))) return null;
  const [row] = await ctx.db
    .select()
    .from(lessons)
    .where(
      and(eq(lessons.ownerId, ctx.ownerId), eq(lessons.projectId, projectId), eq(lessons.id, id)),
    );
  return row ? { ...row, content: lessonSchema.parse(row.content) } : null;
}

export function remediationLessonIds(ctx: ServiceContext, projectId: string) {
  return ctx.db
    .select({ id: lessons.id })
    .from(lessons)
    .where(
      and(
        eq(lessons.ownerId, ctx.ownerId),
        eq(lessons.projectId, projectId),
        isNotNull(lessons.learningTaskId),
      ),
    );
}
