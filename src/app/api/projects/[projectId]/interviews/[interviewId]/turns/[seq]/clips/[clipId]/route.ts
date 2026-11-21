import { clipTarget } from '@/lib/answer-clips';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { pollAnswerClip, uploadAnswerClip } from '@/server/services/answer-clips';
type Route =
  RouteContext<'/api/projects/[projectId]/interviews/[interviewId]/turns/[seq]/clips/[clipId]'>;

async function handle(request: Request, route: Route) {
  const ctx = await getOwnerContext(request.headers);
  if (!ctx) throw new AppError('unauthenticated');
  const target = clipTarget.safeParse(await route.params);
  if (!target.success) throw new AppError('not_found');
  if (request.method === 'GET')
    return Response.json(await pollAnswerClip(ctx, target.data), { headers: privateHeaders });
  if (request.headers.get('x-recording-consent') !== 'true') throw new AppError('consent_required');
  if (request.headers.get('content-type') !== 'audio/wav') throw new AppError('unsupported_type');
  const length = request.headers.get('content-length');
  if (length !== null && !/^\d+$/.test(length)) throw new AppError('invalid_length');
  if (!request.body) throw new AppError('empty');
  return Response.json(
    await uploadAnswerClip(
      ctx,
      target.data,
      request.body,
      length === null ? undefined : Number(length),
    ),
    { headers: privateHeaders },
  );
}
export function PUT(request: Request, route: Route) {
  return withApiErrors(request, 'media.upload', () => handle(request, route));
}
export function GET(request: Request, route: Route) {
  return withApiErrors(request, 'speech.collect', () => handle(request, route));
}
