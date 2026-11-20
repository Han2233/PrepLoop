import { z } from 'zod';
import { parseByteRange } from '../domain/byte-range';
import { AppError } from '../errors';
import { getMediaDownload, uploadRecording } from '../services/media';
import { privateHeaders } from './api-errors';
import { getOwnerContext } from './auth';

const id = z.uuid().toLowerCase();

export async function uploadMedia(request: Request, projectId: string) {
  const ctx = await getOwnerContext(request.headers);
  if (!ctx) throw new AppError('unauthenticated');
  const project = id.safeParse(projectId);
  if (!project.success) throw new AppError('project_not_found');
  const asset = await uploadRecording(ctx, {
    projectId: project.data,
    body: request.body,
    contentType: request.headers.get('content-type'),
    contentLength: request.headers.get('content-length'),
    consentConfirmed: request.headers.get('x-recording-consent') === 'true',
  });
  if (!asset) throw new AppError('project_not_found');
  return Response.json(asset, {
    status: 201,
    headers: { ...privateHeaders, Location: '/api/media/' + asset.id },
  });
}

function matchesEtag(value: string, etag: string, weak: boolean) {
  return (
    value.trim() === '*' ||
    value.split(',').some((item) => {
      const tag = item.trim();
      return (weak ? tag.replace(/^W\//, '') : tag) === etag;
    })
  );
}

export async function downloadMedia(request: Request, assetId: string) {
  const ctx = await getOwnerContext(request.headers);
  if (!ctx) throw new AppError('unauthenticated');
  const parsed = id.safeParse(assetId);
  const asset = parsed.success ? await getMediaDownload(ctx, parsed.data) : null;
  if (!asset) throw new AppError('media_not_found');

  const etag = '"' + asset.sha256 + '"';
  const headers = new Headers({
    ...privateHeaders,
    'Accept-Ranges': 'bytes',
    'Content-Type': asset.mimeType,
    ETag: etag,
  });
  if (asset.attachment) headers.set('Content-Disposition', 'attachment');
  const match = request.headers.get('if-match');
  if (match && !matchesEtag(match, etag, false))
    return new Response(null, { status: 412, headers });
  const noneMatch = request.headers.get('if-none-match');
  if (noneMatch && matchesEtag(noneMatch, etag, true))
    return new Response(null, { status: 304, headers });

  const ifRange = request.headers.get('if-range');
  const range =
    request.method === 'GET' && (ifRange === null || ifRange === etag)
      ? parseByteRange(request.headers.get('range'), asset.sizeBytes)
      : 'full';
  if (range === 'unsatisfiable') {
    headers.set('Content-Range', 'bytes */' + asset.sizeBytes);
    return new Response(null, { status: 416, headers });
  }
  const partial = range !== 'full';
  headers.set('Content-Length', String(partial ? range.end - range.start + 1 : asset.sizeBytes));
  if (partial)
    headers.set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + asset.sizeBytes);
  if (request.method === 'HEAD') return new Response(null, { headers });
  const body = await asset.read(partial ? range : undefined);
  if (!body) throw new AppError('media_not_found');
  return new Response(body, { status: partial ? 206 : 200, headers });
}
