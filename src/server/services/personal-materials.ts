import { beginIntake } from './project-intake';
import { activeInterviewMaterialItems } from '../db/repositories/interview-practice';
import { isInternetSnapshot, personalTopicArea, snapshotSchema } from './project-role';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { documentTextSchema, maxDocumentBytes } from '../../lib/project-documents';
import { focusSchema, materialKindSchema, type MaterialHint } from '../../lib/personal-materials';
import { organizeMaterial } from '../agents/planner/personal-materials';
import type { generateStructured } from '../ai';
import { retryFailedJob } from '../db/repositories/jobs';
import { projectScope, readProject } from '../db/repositories/projects';
import {
  projects,
  jobs,
  personalMaterialItems as items,
  personalMaterials as sources,
} from '../db/schema';
import { internetRole } from '../domain/internet-role';
import { AppError } from '../errors';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import { tokenize } from '../retrieval/search-knowledge-cards';
import { extractDocument } from '../storage/document-text';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';

export const materialJobType = 'material.organize';
const ownedSource = (ctx: ServiceContext, id: string) =>
  and(eq(sources.ownerId, ctx.ownerId), eq(sources.id, z.uuid().parse(id)));
const ownedItem = (ctx: ServiceContext, id: string) =>
  and(eq(items.ownerId, ctx.ownerId), eq(items.id, z.uuid().parse(id)));
const sameOwnerSource = and(eq(sources.id, items.materialId), eq(sources.ownerId, items.ownerId));
const scope = (projectId: string) =>
  or(isNull(sources.projectId), eq(sources.projectId, projectId));

function outsideMaterialHeading(title: string, body?: string) {
  const heading = body?.trimStart().split('\n', 1)[0]?.trimEnd();
  return [title.replace(/\.[^.]+$/, ''), heading].some(
    (text) => text && text.length <= 80 && internetRole(text) === 'outside',
  );
}

async function assertMaterialInScope(ctx: ServiceContext, hint: MaterialHint) {
  const [source] = await ctx.db
    .select({ title: sources.title, body: sources.body })
    .from(sources)
    .where(ownedSource(ctx, hint.materialId));
  if (!source) throw new AppError('not_found');
  if (internetRole(hint.focus) === 'outside' || outsideMaterialHeading(source.title, source.body))
    throw new AppError('internet_role_required');
}

export async function importMaterial(ctx: ServiceContext, input: string | File) {
  let title: string;
  let text: string;
  if (typeof input === 'string') {
    text = input;
    title = text.trim().split(/\r?\n/)[0]?.slice(0, 64) || '粘贴的资料';
  } else {
    if (!input.size || input.size > maxDocumentBytes) throw new AppError('document_limit');
    title = input.name.split(/[\\/]/).pop()?.slice(0, 255) || '面试资料';
    if (/\.(txt|md)$/i.test(title)) {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer());
      } catch {
        throw new AppError('document_unreadable');
      }
    } else {
      text = (await extractDocument(input)).text;
    }
  }
  const result = documentTextSchema.safeParse(text.replace(/\r\n?/g, '\n'));
  if (!result.success)
    throw new AppError(
      result.error.issues.some((i) => i.code === 'too_big') ? 'document_limit' : 'document_no_text',
    );
  const body = result.data;
  if (outsideMaterialHeading(title, body)) throw new AppError('internet_role_required');
  const digest = createHash('sha256').update(body).digest('hex');
  return ctx.db.transaction(async (db) => {
    const tx = { ...ctx, db };
    const [created] = await db
      .insert(sources)
      .values({ ownerId: ctx.ownerId, title, body, digest })
      .onConflictDoNothing({ target: [sources.ownerId, sources.digest] })
      .returning({ id: sources.id });
    if (!created) {
      const [prior] = await db
        .select({ id: sources.id, jobId: sources.jobId })
        .from(sources)
        .where(and(eq(sources.ownerId, ctx.ownerId), eq(sources.digest, digest)));
      if (!prior) throw new AppError('conflict');
      if (prior.jobId) await retryFailedJob(tx, materialJobType, prior.jobId);
      return prior.id;
    }
    const jobId = await enqueueJob(tx, {
      type: materialJobType,
      idempotencyKey: created.id,
      payload: { materialId: created.id },
    });
    await db.update(sources).set({ jobId }).where(ownedSource(tx, created.id));
    return created.id;
  });
}

export function listMaterials(ctx: ServiceContext) {
  return ctx.db
    .select({
      id: sources.id,
      title: sources.title,
      enabled: sources.enabled,
      projectId: sources.projectId,
      readyAt: sources.readyAt,
      status: jobs.status,
    })
    .from(sources)
    .leftJoin(jobs, and(eq(jobs.id, sources.jobId), eq(jobs.ownerId, ctx.ownerId)))
    .where(eq(sources.ownerId, ctx.ownerId))
    .orderBy(desc(sources.createdAt), sources.id);
}
export async function materialDetail(ctx: ServiceContext, id: string) {
  const [material] = await ctx.db.select().from(sources).where(ownedSource(ctx, id));
  if (!material) return null;
  const rows = material.readyAt
    ? await ctx.db
        .select()
        .from(items)
        .where(and(eq(items.ownerId, ctx.ownerId), eq(items.materialId, id)))
        .orderBy(items.offset, items.id)
    : [];
  return { material, items: rows };
}

export function activeMaterialFamilies(ctx: ServiceContext) {
  return ctx.db
    .selectDistinctOn([items.family, items.materialId], {
      family: items.family,
      itemId: items.id,
      materialId: sources.id,
      title: sources.title,
    })
    .from(items)
    .innerJoin(sources, sameOwnerSource)
    .where(
      and(
        eq(items.ownerId, ctx.ownerId),
        eq(items.enabled, true),
        eq(sources.enabled, true),
        isNotNull(sources.readyAt),
        ne(items.kind, 'recollection'),
      ),
    )
    .orderBy(items.family, items.materialId, items.offset, items.id);
}
export async function retryMaterial(ctx: ServiceContext, id: string, projectId?: string) {
  const [row] = await ctx.db
    .select({ jobId: sources.jobId })
    .from(sources)
    .where(
      and(
        ownedSource(ctx, id),
        projectId ? and(scope(projectId), eq(sources.enabled, true)) : undefined,
      ),
    );
  if (!row?.jobId) throw new AppError('not_found');
  await retryFailedJob(ctx, materialJobType, row.jobId);
}
export async function updateMaterial(
  ctx: ServiceContext,
  id: string,
  enabled: boolean,
  projectId: string | null,
) {
  if (projectId) {
    const project = await readProject(ctx, z.uuid().parse(projectId));
    if (!project) throw new AppError('not_found');
    if (
      enabled &&
      project.intakeSnapshot &&
      !isInternetSnapshot(snapshotSchema.parse(project.intakeSnapshot))
    )
      throw new AppError('internet_role_required');
  }
  const [row] = await ctx.db
    .update(sources)
    .set({ enabled, projectId })
    .where(ownedSource(ctx, id))
    .returning({ id: sources.id });
  if (!row) throw new AppError('not_found');
}
export async function updateMaterialItem(
  ctx: ServiceContext,
  id: string,
  input: { focus: string; kind: z.infer<typeof materialKindSchema>; enabled: boolean },
) {
  const data = z
    .strictObject({ focus: focusSchema, kind: materialKindSchema, enabled: z.boolean() })
    .parse(input);
  const [row] = await ctx.db
    .update(items)
    .set({
      ...data,
      family: sql`case when ${items.focus} <> ${data.focus} then ${data.focus} else ${items.family} end`,
      keywords: sql`case when ${items.focus} <> ${data.focus} then array[]::text[] else ${items.keywords} end`,
    })
    .where(ownedItem(ctx, id))
    .returning({ id: items.id });
  if (!row) throw new AppError('not_found');
}

function overlapScore(target: Set<string>, text: string) {
  const terms = new Set(tokenize(text));
  let matches = 0;
  for (const term of terms) if (target.has(term)) matches++;
  return matches / Math.sqrt(Math.max(1, terms.size));
}

export async function materialCandidates(
  ctx: ServiceContext,
  projectId: string,
  target: string,
): Promise<MaterialHint[]> {
  const rows = await ctx.db
    .select({
      itemId: items.id,
      materialId: items.materialId,
      focus: items.focus,
      family: items.family,
      keywords: items.keywords,
      title: sources.title,
    })
    .from(items)
    .innerJoin(sources, sameOwnerSource)
    .where(
      and(
        eq(items.ownerId, ctx.ownerId),
        exists(
          ctx.db
            .select({ id: projects.id })
            .from(projects)
            .where(projectScope(ctx.ownerId, projectId)),
        ),
        scope(projectId),
        eq(sources.enabled, true),
        isNotNull(sources.readyAt),
        eq(items.enabled, true),
        ne(items.kind, 'recollection'),
      ),
    )
    .orderBy(asc(items.id));
  const terms = new Set(tokenize(target));
  const ranked = rows
    .filter((row) => internetRole(row.focus) !== 'outside' && !outsideMaterialHeading(row.title))
    .map((row) => ({
      row,
      score: overlapScore(terms, [row.focus, row.family, ...row.keywords].join(' ')),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
  const families = new Set<string>();
  const result: MaterialHint[] = [];
  for (const { row } of ranked) {
    if (families.has(row.family)) continue;
    families.add(row.family);
    result.push({ itemId: row.itemId, materialId: row.materialId, focus: row.focus });
    if (result.length === 12) break;
  }
  return result;
}

export function createMaterialHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const { materialId } = z.strictObject({ materialId: z.uuid() }).parse(job.payload);
    const [source] = await ctx.db.select().from(sources).where(ownedSource(ctx, materialId));
    if (!source) throw new JobFailure('material_missing', false);
    const done = { status: 'succeeded', step: 'saved', state: { materialId } } as const;
    if (source.readyAt) return done;
    if (outsideMaterialHeading(source.title, source.body))
      throw new JobFailure('internet_role_required', false);
    // The next import can reuse the previous one's decision names, even with multiple workers.
    const [first] = await ctx.db
      .select({ id: sources.id })
      .from(sources)
      .innerJoin(jobs, and(eq(sources.jobId, jobs.id), eq(jobs.ownerId, ctx.ownerId)))
      .where(
        and(
          eq(sources.ownerId, ctx.ownerId),
          isNull(sources.readyAt),
          inArray(jobs.status, ['queued', 'running']),
        ),
      )
      .orderBy(sources.createdAt, sources.id)
      .limit(1);
    if (first && first.id !== source.id)
      return { status: 'queued', step: 'waiting', state: job.state, delaySeconds: 3 };
    let offset = z
      .int()
      .min(0)
      .max(source.body.length)
      .parse(job.state.offset ?? 0);
    while (offset < source.body.length) {
      signal.throwIfAborted();
      let end = Math.min(offset + 3000, source.body.length);
      if (end < source.body.length) {
        const segment = source.body.slice(offset, end);
        const boundary = Math.max(segment.lastIndexOf('\n'), segment.lastIndexOf('。'));
        if (boundary > 1500) end = offset + boundary + 1;
      }
      const chunk = source.body.slice(offset, end);
      const known = await ctx.db
        .selectDistinct({ family: items.family })
        .from(items)
        .innerJoin(sources, sameOwnerSource)
        .where(
          and(
            eq(items.ownerId, ctx.ownerId),
            eq(items.enabled, true),
            ne(items.kind, 'recollection'),
            or(
              eq(items.materialId, materialId),
              and(isNotNull(sources.readyAt), eq(sources.enabled, true)),
            ),
          ),
        );
      const terms = new Set(tokenize(chunk));
      const families = known
        .map(({ family }) => ({ family, score: overlapScore(terms, family) }))
        .sort((a, b) => b.score - a.score || a.family.localeCompare(b.family))
        .slice(0, 40)
        .map((r) => r.family);
      const call = await organizeMaterial(
        chunk,
        families,
        { ...ctx, related: { type: 'personal_material', id: materialId } },
        signal,
        generate,
      );
      await ctx.db.transaction(async (db) => {
        const entries = call.output.items
          .filter((row) => row.kind === 'recollection' || internetRole(row.focus) !== 'outside')
          .map((row) => ({
            ...row,
            ownerId: ctx.ownerId,
            materialId,
            offset: offset + chunk.indexOf(row.quote),
          }));
        if (entries.length) await db.insert(items).values(entries).onConflictDoNothing();
        const last = end === source.body.length;
        if (last)
          await db.update(sources).set({ readyAt: new Date() }).where(ownedSource(ctx, materialId));
        await checkpoint(
          { step: last ? 'saved' : 'organizing', state: { materialId, offset: end } },
          db,
        );
      });
      offset = end;
    }
    return done;
  };
}

/** The user chose this one neutral topic as their goal. Never send the source or recalled answer. */
export async function prepareFromMaterial(ctx: ServiceContext, projectId: string, itemId: string) {
  return ctx.db.transaction(async (db) => {
    const tx = { db, ownerId: ctx.ownerId };
    const [hint] = await activeInterviewMaterialItems(tx, null, [z.uuid().parse(itemId)]);
    if (!hint) throw new AppError('not_found');
    await assertMaterialInScope(tx, hint);
    await beginIntake(tx, projectId, {
      goal: '我想准备互联网岗位面试，练习这个考点。请梳理需要理解的原理和应用条件。\n' + hint.focus,
    });
    // A retry may find a completed project. Do not replace topics added in the meantime.
    await db
      .update(projects)
      .set({ materialTopics: [hint] })
      .where(
        and(
          projectScope(ctx.ownerId, projectId),
          sql`jsonb_array_length(${projects.materialTopics}) = 0`,
        ),
      );
  });
}

export async function addMaterialTopic(ctx: ServiceContext, projectId: string, itemId: string) {
  return ctx.db.transaction(async (db) => {
    const projectWhere = projectScope(ctx.ownerId, z.uuid().parse(projectId));
    const [project] = await db
      .select({
        topics: projects.materialTopics,
        roleId: projects.roleId,
        goal: projects.intakeGoal,
        snapshot: projects.intakeSnapshot,
      })
      .from(projects)
      .where(projectWhere)
      .for('update');
    if (!project || (project.goal !== null && !project.snapshot)) throw new AppError('not_found');
    if (project.snapshot && !isInternetSnapshot(snapshotSchema.parse(project.snapshot)))
      throw new AppError('internet_role_required');
    const [hint] = await activeInterviewMaterialItems({ db, ownerId: ctx.ownerId }, projectId, [
      z.uuid().parse(itemId),
    ]);
    if (!hint) throw new AppError('not_found');
    await assertMaterialInScope({ db, ownerId: ctx.ownerId }, hint);
    const existing = project.topics.find((t) => t.itemId === hint.itemId || t.focus === hint.focus);
    if (!existing)
      await db
        .update(projects)
        .set({ materialTopics: [...project.topics, hint] })
        .where(projectWhere);
    return personalTopicArea(project.roleId, [existing ?? hint]).topics[0]!.skillId;
  });
}

export async function materialSuggestions(
  ctx: ServiceContext,
  projectId: string,
  goal: string,
  exercises: string[],
) {
  const candidates = await materialCandidates(ctx, projectId, goal);
  const planned = exercises.map((text) => new Set(tokenize(text)));
  return candidates
    .filter((h) => {
      const focus = new Set(tokenize(h.focus));
      return (
        focus.size > 0 &&
        !planned.some((terms) => [...focus].filter((t) => terms.has(t)).length / focus.size >= 0.65)
      );
    })
    .slice(0, 3);
}
