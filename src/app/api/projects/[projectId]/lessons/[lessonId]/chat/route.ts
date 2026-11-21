import { chatQuestion, courseTarget } from '@/lib/classroom';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { askInClass } from '@/server/services/classroom';

export function POST(
  request: Request,
  route: RouteContext<'/api/projects/[projectId]/lessons/[lessonId]/chat'>,
) {
  return withApiErrors(request, 'tutor.chat', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');
    const target = courseTarget.safeParse(await route.params);
    if (!target.success) throw new AppError('not_found');
    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
      throw new AppError('validation');
    const input = chatQuestion.safeParse(await request.json().catch(() => null));
    if (!input.success) throw new AppError('validation');
    const events = await askInClass(ctx, target.data, input.data, request.signal);
    const encoder = new TextEncoder();
    return new Response(
      events.pipeThrough(
        new TransformStream({
          transform(event, controller) {
            controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
          },
        }),
      ),
      { headers: { ...privateHeaders, 'Content-Type': 'application/x-ndjson; charset=utf-8' } },
    );
  });
}
