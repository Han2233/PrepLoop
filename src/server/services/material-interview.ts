import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { focusSchema } from '../../lib/personal-materials';
import { insertInterview, readInterview } from '../db/repositories/interviews';
import { projectScope, readProject } from '../db/repositories/projects';
import { readInterviewSettings } from '../db/repositories/users';
import { personalMaterialItems, personalMaterials, projects } from '../db/schema';
import { advanceInterview, createInterviewState } from '../domain/interview-state';
import { materialReference, inferFormat } from '../domain/interview-depth';
import { internetRole } from '../domain/internet-role';
import { AppError } from '../errors';
import type { ServiceContext } from './context';
import { assertRouteCurrent } from './project-refresh';
import {
  isInternetSnapshot,
  personalTopicArea,
  roleForProject,
  snapshotSchema,
} from './project-role';

export const maxMaterialInterviewQuestions = 30;
export const materialInterviewSelection = z.strictObject({
  projectId: z.uuid(),
  interviewId: z.uuid(),
  materialId: z.uuid(),
  itemIds: z
    .array(z.uuid())
    .min(1)
    .max(maxMaterialInterviewQuestions)
    .refine((ids) => new Set(ids).size === ids.length),
});

type Material = typeof personalMaterials.$inferSelect;
type Item = typeof personalMaterialItems.$inferSelect;

function isolatedQuestion(source: Material, item: Item) {
  if (
    !item.enabled ||
    item.kind !== 'question' ||
    item.offset < 0 ||
    source.body.slice(item.offset, item.offset + item.quote.length) !== item.quote ||
    internetRole(item.focus) === 'outside'
  )
    return null;
  const text = item.quote
    .replace(/^\s*(?:[-*]\s+)?(?:(?:[0-9０-９]{1,3}[.．、)）]|[Qq][0-9０-９]{1,3}[:：])\s*)?/, '')
    .replace(/^(?:面试官|问)\s*[:：]\s*/, '')
    .trim();
  if (
    text.length < 2 ||
    text.length > 900 ||
    /(?:^|\n|\s|[?？])(?:参考答案|(?:作者|我的|面试)(?:的)?(?:回答|答案)|回答|答案|答复|答|[Aa])\s*[:：]/u.test(
      text,
    )
  )
    return null;
  const focus = focusSchema.safeParse(item.focus);
  return focus.success
    ? { id: item.id, text, hint: { itemId: item.id, materialId: source.id, focus: focus.data } }
    : null;
}

/** Raw excerpts are private. Render only eligible questions in document order. */
export async function materialInterviewQuestions(
  ctx: ServiceContext,
  projectId: string,
  materialId: string,
  lock = false,
) {
  const sourceScope = and(
    eq(personalMaterials.ownerId, ctx.ownerId),
    eq(personalMaterials.id, materialId),
  );
  const sourceQuery = ctx.db.select().from(personalMaterials).where(sourceScope);
  const [source] = await (lock ? sourceQuery.for('share') : sourceQuery);
  if (!source || (source.projectId && source.projectId !== projectId)) return null;
  const material = {
    id: source.id,
    title: source.title,
    enabled: source.enabled,
    readyAt: source.readyAt,
    jobId: source.jobId,
  };
  if (!source.enabled || !source.readyAt) return { material, questions: [] };
  const query = ctx.db
    .select()
    .from(personalMaterialItems)
    .where(
      and(
        eq(personalMaterialItems.ownerId, ctx.ownerId),
        eq(personalMaterialItems.materialId, materialId),
        eq(personalMaterialItems.kind, 'question'),
        eq(personalMaterialItems.enabled, true),
      ),
    )
    .orderBy(asc(personalMaterialItems.offset), asc(personalMaterialItems.id));
  const items = await (lock ? query.for('share') : query);
  const offsets = new Set<string>();
  const questions = items.flatMap((item) => {
    const question = isolatedQuestion(source, item);
    if (!question) return [];
    const key = item.offset + ':' + item.quote;
    if (offsets.has(key)) return [];
    offsets.add(key);
    return [question];
  });
  return { material, questions };
}

export async function startMaterialInterview(
  ctx: ServiceContext,
  input: z.infer<typeof materialInterviewSelection>,
) {
  const { projectId, interviewId, materialId, itemIds } = materialInterviewSelection.parse(input);
  await ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const project = await readProject(tx, projectId, true);
    if (!project) throw new AppError('project_not_found');
    const previous = await readInterview(tx, projectId, interviewId);
    if (previous) {
      const priorIds = previous.state.plan.map((topic) => topic.materialQuestion?.itemId);
      if (
        previous.source === 'mock' &&
        previous.state.materialInterview?.materialId === materialId &&
        priorIds.length === itemIds.length &&
        itemIds.every((id) => priorIds.includes(id))
      )
        return;
      throw new AppError('not_found');
    }
    if (project.intakeSnapshot && !isInternetSnapshot(snapshotSchema.parse(project.intakeSnapshot)))
      throw new AppError('internet_role_required');
    await assertRouteCurrent(tx, project);
    const material = await materialInterviewQuestions(tx, projectId, materialId, true);
    const requested = new Set(itemIds);
    const picked = material?.questions.filter((question) => requested.has(question.id));
    if (!picked || picked.length !== requested.size) throw new AppError('not_found');

    // Keep a stable copy of the neutral title so earlier feedback and retakes stay usable.
    const byItem = new Map(project.materialTopics.map((hint) => [hint.itemId, hint]));
    const hints = picked.map(({ hint }) => byItem.get(hint.itemId) ?? hint);
    const additions = hints.filter((hint) => !byItem.has(hint.itemId));
    const projectTopics = [...project.materialTopics, ...additions];
    const [role, settings] = await Promise.all([
      roleForProject(project, projectTopics),
      readInterviewSettings(tx),
    ]);
    const planned = personalTopicArea(role.roleId, hints).topics.map((topic, index) => {
      const text = picked[index]!.text;
      const publicCard = materialReference(role.name, text);
      return {
        practice: {
          approach: 'baseline' as const,
          recentQuestions: [],
          format: inferFormat(text),
          ...(publicCard && { publicCard }),
        },
        focus: topic.title,
        angle: 'practice' as const,
        skillIds: [topic.skillId],
        materialQuestion: { itemId: picked[index]!.id, text },
      };
    });
    const asking = advanceInterview(
      {
        ...createInterviewState(
          role,
          planned,
          Math.min(settings.maxFollowUps, role.followUpPolicy.maxFollowUps),
        ),
        session: { round: 'professional' },
        materialInterview: { materialId },
      },
      { type: 'start' },
    );
    const criterionIds = role.criteria
      .filter((criterion) => asking.plan[0]!.skillIds.includes(criterion.skillId))
      .map((criterion) => criterion.criterionId);
    const state = advanceInterview(asking, {
      type: 'present_material',
      targetCriterionIds: criterionIds,
    });
    state.turns[0]!.reviewScope = criterionIds;
    const row = await insertInterview(tx, {
      id: interviewId,
      projectId,
      state,
      resumeId: project.currentResumeId,
      jdId: project.currentJdId,
    });
    if (!row) throw new AppError('not_found');
    if (additions.length)
      await db
        .update(projects)
        .set({ materialTopics: projectTopics })
        .where(projectScope(ctx.ownerId, projectId));
  });
}
