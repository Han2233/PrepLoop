import { z } from 'zod';
import { parseByteRange } from '../domain/byte-range';
import { getMediaDownload, uploadRecording } from '../services/media';
import { UploadError } from '../storage/file-storage';
import { getOwnerContext } from './auth';

const id = z.uuid().toLowerCase();
const privateHeaders = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
};
const uploadErrors = {
  consent_required: [400, '请先确认有权上传这段录音。'],
  empty: [400, '录音文件不能为空。'],
  invalid_length: [400, '文件大小与请求不符。'],
  too_large: [413, '录音超过单文件大小上限。'],
  unsupported_type: [415, '不支持该录音格式，或文件内容与声明格式不符。'],
} as const;

function errorResponse(request: Request, status: number, message: string) {
  const init = { status, headers: privateHeaders };
  return request.method === 'HEAD'
    ? new Response(null, init)
    : Response.json({ error: message }, init);
}

export async function uploadMedia(request: Request, projectId: string) {
  const ctx = await getOwnerContext(request.headers);
  if (!ctx) return errorResponse(request, 401, '请先登录。');
  const project = id.safeParse(projectId);
  if (!project.success) return errorResponse(request, 404, '项目不存在。');
  try {
    const asset = await uploadRecording(ctx, {
      projectId: project.data,
      body: request.body,
      contentType: request.headers.get('content-type'),
      contentLength: request.headers.get('content-length'),
      consentConfirmed: request.headers.get('x-recording-consent') === 'true',
    });
    if (!asset) return errorResponse(request, 404, '项目不存在。');
    return Response.json(asset, {
      status: 201,
      headers: { ...privateHeaders, Location: '/api/media/' + asset.id },
    });
  } catch (error) {
    if (!(error instanceof UploadError)) throw error;
    const [status, message] = uploadErrors[error.code];
    return errorResponse(request, status, message);
  }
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
  if (!ctx) return errorResponse(request, 401, '请先登录。');
  const parsed = id.safeParse(assetId);
  const asset = parsed.success ? await getMediaDownload(ctx, parsed.data) : null;
  if (!asset) return errorResponse(request, 404, '媒体文件不存在。');

  const etag = '"' + asset.sha256 + '"';
  const headers = new Headers({
    ...privateHeaders,
    'Accept-Ranges': 'bytes',
    'Content-Type': asset.mimeType,
    ETag: etag,
  });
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
  if (!body) return errorResponse(request, 404, '媒体文件不存在。');
  return new Response(body, { status: partial ? 206 : 200, headers });
}
