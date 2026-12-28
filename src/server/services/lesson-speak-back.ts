import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { classifyRoleArchetype } from '../../lib/role-archetype';
import {
  gradeSpeakBack,
  lessonV2MetaSchema,
  type SpeakBackDrill,
  type SpeakBackGrade,
} from '../agents/tutor/compose-v2';
import type { generateStructured } from '../ai';
import { lessons } from '../db/schema';
import { AppError } from '../errors';
import { lessonRetrievalSnapshotSchema } from '../retrieval/retrieval-snapshot';
import type { ServiceContext } from './context';

export const speakBackRequestSchema = z.object({
  answer: z.string().trim().min(5).max(4000),
});

function extractSpeakBackDrill(content: unknown): { title: string; drill: SpeakBackDrill } {
  const record = content && typeof content === 'object' ? (content as Record<string, unknown>) : {};
  const title =
    typeof record.title === 'string' && record.title.trim() ? record.title.trim() : '面试复述';

  const v2Parsed = lessonV2MetaSchema.safeParse(record.v2 ?? record.lessonV2Meta);
  if (v2Parsed.success) {
    return { title, drill: v2Parsed.data.speakBackDrill };
  }

  // Graceful fallback for v1.0.0 lessons without v2 metadata.
  const target =
    record.target && typeof record.target === 'object'
      ? (record.target as Record<string, unknown>)
      : null;
  const rawCriteria = Array.isArray(target?.criteria)
    ? target.criteria.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  const rawObjectives = Array.isArray(record.objectives)
    ? record.objectives.filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
    : [];
  const signals = [...rawCriteria, ...rawObjectives].slice(0, 4);
  while (signals.length < 2) {
    signals.push(signals.length === 0 ? `讲清「${title}」的核心机制` : '说明边界条件与风险应对');
  }
  return {
    title,
    drill: {
      prompt: `请用 60 秒向面试官讲清「${title}」的核心思路与边界取舍。`,
      keySignals: signals,
      sampleStrongAnswer: signals.join('；') + '。',
    },
  };
}

export async function gradeLessonSpeakBack(
  ctx: ServiceContext,
  lessonId: string,
  answer: string,
  generate?: typeof generateStructured,
  signal?: AbortSignal,
): Promise<SpeakBackGrade> {
  if (!z.uuid().safeParse(lessonId).success) throw new AppError('not_found');
  const validated = speakBackRequestSchema.safeParse({ answer });
  if (!validated.success) throw new AppError('validation');

  const [row] = await ctx.db
    .select({
      id: lessons.id,
      content: lessons.content,
      retrieval: lessons.retrieval,
    })
    .from(lessons)
    .where(and(eq(lessons.ownerId, ctx.ownerId), eq(lessons.id, lessonId)))
    .limit(1);

  if (!row) throw new AppError('not_found');

  const retrieval = lessonRetrievalSnapshotSchema.safeParse(row.retrieval);
  const { title, drill } = extractSpeakBackDrill(row.content);
  const roleArchetype = classifyRoleArchetype({
    roleId: retrieval.success ? retrieval.data.roleId : undefined,
    title,
  });

  const result = await gradeSpeakBack(
    {
      topic: title,
      roleArchetype,
      prompt: drill.prompt,
      keySignals: drill.keySignals,
      sampleStrongAnswer: drill.sampleStrongAnswer,
      answer: validated.data.answer,
    },
    { ...ctx, related: { type: 'lesson', id: lessonId } },
    signal,
    generate,
  );

  return result.output;
}
