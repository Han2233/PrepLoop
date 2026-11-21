import { randomUUID } from 'node:crypto';
import { documentMime } from '../../lib/project-documents';
import {
  findMediaAsset,
  findOwnedProject,
  insertMediaAsset,
} from '../db/repositories/media-assets';
import { audioFormat, matchesAudioHeader } from '../domain/audio-format';
import type { ByteRange } from '../domain/byte-range';
import { getEnv } from '../env';
import { UploadError, type FileStorage } from '../storage/file-storage';
import { LocalFileStorage } from '../storage/local-file-storage';
import type { ServiceContext } from './context';
import { publishRecording } from './recordings';

interface RecordingUpload {
  interviewId?: string;
  projectId: string;
  consentConfirmed: boolean;
  contentType: string | null;
  contentLength: string | null;
  body: ReadableStream<Uint8Array> | null;
}

export async function uploadRecording(
  ctx: ServiceContext,
  input: RecordingUpload,
  storage: FileStorage = new LocalFileStorage(getEnv().STORAGE_DIR),
) {
  if (!(await findOwnedProject(ctx, input.projectId))) return null;
  if (!input.consentConfirmed) throw new UploadError('consent_required');
  const format = audioFormat(input.contentType);
  if (!format) throw new UploadError('unsupported_type');
  if (input.contentLength !== null && !/^\d+$/.test(input.contentLength))
    throw new UploadError('invalid_length');
  const expectedBytes = input.contentLength === null ? undefined : Number(input.contentLength);
  const maxBytes = getEnv().MEDIA_MAX_UPLOAD_BYTES;
  if (expectedBytes !== undefined && expectedBytes > maxBytes) throw new UploadError('too_large');
  if (!input.body || expectedBytes === 0) throw new UploadError('empty');

  const id = randomUUID();
  const storageKey = ctx.ownerId + '/' + input.projectId + '/' + id + '.' + format.extension;
  const consentConfirmedAt = new Date();
  const { sizeBytes, sha256 } = await storage.put(storageKey, input.body, {
    maxBytes,
    expectedBytes,
    inspectPrefix(bytes) {
      if (!matchesAudioHeader(format.mime, bytes)) throw new UploadError('unsupported_type');
    },
  });
  try {
    const asset = {
      id,
      projectId: input.projectId,
      kind: 'recording' as const,
      storageKey,
      mimeType: format.mime,
      sizeBytes,
      sha256,
      consentConfirmedAt,
    };
    if (input.interviewId) {
      const published = await publishRecording(ctx, input.interviewId, asset);
      if (published.id !== id) await storage.delete(storageKey);
      return published;
    }
    await insertMediaAsset(ctx, asset);
  } catch (error) {
    // A lost acknowledgement can follow a successful database commit.
    if (!(await findMediaAsset(ctx, id))) {
      await storage.delete(storageKey);
      throw error;
    }
  }
  return {
    id,
    mimeType: format.mime,
    sizeBytes,
    ...(input.interviewId ? { interviewId: input.interviewId } : {}),
  };
}

export async function getMediaDownload(
  ctx: ServiceContext,
  assetId: string,
  storage: FileStorage = new LocalFileStorage(getEnv().STORAGE_DIR),
) {
  const asset = await findMediaAsset(ctx, assetId);
  if (!asset) return null;
  const format =
    asset.kind === 'document'
      ? Object.entries(documentMime)
          .map(([extension, mime]) => ({ extension, mime }))
          .find(({ mime }) => mime === asset.mimeType)
      : audioFormat(asset.mimeType);
  const prefix = ctx.ownerId + '/' + asset.projectId + '/' + asset.id + '.';
  if (!format || asset.storageKey !== prefix + format.extension)
    throw new Error('Invalid media metadata.');
  const file = await storage.stat(asset.storageKey);
  if (!file) return null;
  if (file.sizeBytes !== asset.sizeBytes)
    throw new Error('Stored media size differs from its metadata.');
  return {
    mimeType: format.mime,
    attachment: asset.kind === 'document',
    sizeBytes: file.sizeBytes,
    sha256: asset.sha256,
    read: (range?: ByteRange) => storage.get(asset.storageKey, range),
  };
}
