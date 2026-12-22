import { randomUUID } from 'node:crypto';
import {
  documentInputSchema,
  documentKindSchema,
  maxDocumentBytes,
  projectIdSchema,
  type DocumentInput,
  type DocumentKind,
} from '../../lib/project-documents';
import { findMediaAsset } from '../db/repositories/media-assets';
import {
  appendDocument,
  documentHistory,
  readDocument,
  type DocumentSource,
} from '../db/repositories/project-documents';
import { targetSignal } from '../domain/internet-role';
import { queueRouteRefresh } from './project-refresh';
import { readProject } from '../db/repositories/projects';
import { getEnv } from '../env';
import { AppError } from '../errors';
import { extractDocument } from '../storage/document-text';
import type { FileStorage } from '../storage/file-storage';
import { LocalFileStorage } from '../storage/local-file-storage';
import type { ServiceContext } from './context';

export async function projectDocumentWorkspace(
  ctx: ServiceContext,
  projectId: string,
  kind: DocumentKind,
  requestedId?: string,
) {
  const project = await readProject(ctx, projectId);
  if (!project) return null;
  const currentId = kind === 'resume' ? project.currentResumeId : project.currentJdId;
  const id = requestedId ?? currentId;
  const [history, selected] = await Promise.all([
    documentHistory(ctx, projectId, kind),
    id ? readDocument(ctx, projectId, kind, id) : undefined,
  ]);
  if (id && !selected) return null;
  return { project, currentId, history, selected };
}

export async function saveProjectDocument(
  ctx: ServiceContext,
  projectId: string,
  kind: DocumentKind,
  id: string,
  input: DocumentInput,
  storage: FileStorage = new LocalFileStorage(getEnv().STORAGE_DIR),
) {
  projectIdSchema.parse(id);
  documentKindSchema.parse(kind);
  if (!(await readProject(ctx, projectId))) throw new AppError('project_not_found');
  const data = documentInputSchema.parse(input);
  function checkRole(text: string) {
    if (kind === 'job_description' && targetSignal('', text) === 'outside')
      throw new AppError('internet_role_required');
  }
  if (data.mode === 'text') {
    checkRole(data.text);
    return appendDocument(ctx, projectId, kind, id, data.text, undefined, queueRouteRefresh);
  }
  const { text, source } = await stageDocumentFile(ctx, projectId, data.file, storage);
  const { id: assetId, storageKey } = source;
  let result;
  try {
    checkRole(text);
    result = await appendDocument(ctx, projectId, kind, id, text, source, queueRouteRefresh);
  } catch (error) {
    // A connection can drop after COMMIT. Keep the bytes if their metadata was published.
    if (await findMediaAsset(ctx, assetId)) return { id, created: true };
    await storage.delete(storageKey);
    throw error;
  }
  if (!result.created) await storage.delete(storageKey);
  return result;
}

export async function stageDocumentFile(
  ctx: ServiceContext,
  projectId: string,
  file: File,
  storage: FileStorage,
) {
  const { fileName, extension, mime, text } = await extractDocument(file);
  const assetId = randomUUID();
  const storageKey = ctx.ownerId + '/' + projectId + '/' + assetId + '.' + extension;
  const stored = await storage.put(storageKey, file.stream(), {
    maxBytes: maxDocumentBytes,
    expectedBytes: file.size,
  });
  const source: DocumentSource = {
    id: assetId,
    name: fileName,
    mimeType: mime,
    storageKey,
    ...stored,
  };
  return { text, source };
}
