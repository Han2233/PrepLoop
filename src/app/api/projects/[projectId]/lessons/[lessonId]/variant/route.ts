import { z } from 'zod';
import { linkedPracticeTarget } from '@/lib/classroom';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { prepareVariant } from '@/server/services/lesson-practice';

export function POST(
  request: Request,
  route: { params: Promise<{ projectId: string; lessonId: string }> },
) {
  return withApiErrors(request, 'lesson.generate', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');
    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
      throw new AppError('validation');
    const body = z
      .strictObject({ digest: linkedPracticeTarget.shape.digest })
      .safeParse(await request.json().catch(() => null));
    if (!body.success) throw new AppError('validation');
    const target = linkedPracticeTarget.safeParse({ ...(await route.params), ...body.data });
    if (!target.success) throw new AppError('not_found');
    await prepareVariant(ctx, target.data);
    return new Response(null, { status: 204, headers: privateHeaders });
  });
}
