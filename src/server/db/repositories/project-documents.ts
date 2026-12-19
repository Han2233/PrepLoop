import { and, desc, eq, inArray, max, sql } from 'drizzle-orm';
import type { DocumentKind } from '../../../lib/project-documents';
import { AppError } from '../../errors';
import type { ServiceContext } from '../../services/context';
import { mediaAssets, projectDocuments as docs, projects } from '../schema';
import { projectScope } from './projects';

const metadata = {
  id: docs.id,
  kind: docs.kind,
  versionNo: docs.versionNo,
  createdAt: docs.createdAt,
  sourceName: docs.sourceName,
};
function scope(ownerId: string, projectId: string) {
  return and(eq(docs.ownerId, ownerId), eq(docs.projectId, projectId));
}

export async function currentDocumentSummaries(
  { db, ownerId }: ServiceContext,
  projectId: string,
  ids: string[],
) {
  if (!ids.length) return [];
  return db
    .select({ ...metadata, preview: sql<string>`left(${docs.text}, 160)` })
    .from(docs)
    .where(and(scope(ownerId, projectId), inArray(docs.id, ids)));
}

export function documentHistory(
  { db, ownerId }: ServiceContext,
  projectId: string,
  kind: DocumentKind,
) {
  return db
    .select(metadata)
    .from(docs)
    .where(and(scope(ownerId, projectId), eq(docs.kind, kind)))
    .orderBy(desc(docs.versionNo));
}

export async function readDocument(
  { db, ownerId }: ServiceContext,
  projectId: string,
  kind: DocumentKind,
  id: string,
) {
  const [document] = await db
    .select({ ...metadata, text: docs.text, sourceAssetId: docs.sourceAssetId })
    .from(docs)
    .where(and(scope(ownerId, projectId), eq(docs.kind, kind), eq(docs.id, id)));
  return document;
}

export type DocumentSource = Pick<
  typeof mediaAssets.$inferInsert,
  'storageKey' | 'mimeType' | 'sizeBytes' | 'sha256'
> & { id: string; name: string };

export async function appendDocument(
  ctx: ServiceContext,
  projectId: string,
  kind: DocumentKind,
  id: string,
  text: string,
  source?: DocumentSource,
  onCreated?: (tx: ServiceContext, projectId: string) => Promise<void>,
) {
  const { db, ownerId } = ctx;
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(projectScope(ownerId, projectId))
      .for('update');
    if (!project) throw new AppError('project_not_found');
    const existing = await readDocument({ db: tx, ownerId }, projectId, kind, id);
    if (existing) {
      if (existing.text !== text || existing.sourceName !== (source?.name ?? null))
        throw new AppError('conflict');
      if (source && existing.sourceAssetId) {
        const [asset] = await tx
          .select({ sha256: mediaAssets.sha256 })
          .from(mediaAssets)
          .where(
            and(
              eq(mediaAssets.ownerId, ownerId),
              eq(mediaAssets.id, existing.sourceAssetId),
              eq(mediaAssets.projectId, projectId),
            ),
          );
        if (asset?.sha256 !== source.sha256) throw new AppError('conflict');
      }
      return { id, created: false };
    }
    const [last] = await tx
      .select({ number: max(docs.versionNo) })
      .from(docs)
      .where(and(scope(ownerId, projectId), eq(docs.kind, kind)));
    if (source) {
      const { id, storageKey, mimeType, sizeBytes, sha256 } = source;
      await tx.insert(mediaAssets).values({
        id,
        storageKey,
        mimeType,
        sizeBytes,
        sha256,
        ownerId,
        projectId,
        kind: 'document',
      });
    }
    await tx.insert(docs).values({
      id,
      ownerId,
      projectId,
      kind,
      versionNo: (last?.number ?? 0) + 1,
      text,
      sourceAssetId: source?.id,
      sourceName: source?.name,
    });
    await tx
      .update(projects)
      .set(kind === 'resume' ? { currentResumeId: id } : { currentJdId: id })
      .where(projectScope(ownerId, projectId));
    await onCreated?.({ db: tx, ownerId }, projectId);
    return { id, created: true };
  });
}
