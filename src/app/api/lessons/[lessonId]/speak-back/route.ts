import { z } from 'zod';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { gradeLessonSpeakBack, speakBackRequestSchema } from '@/server/services/lesson-speak-back';

export function POST(request: Request, route: { params: Promise<{ lessonId: string }> }) {
  return withApiErrors(request, 'tutor.chat', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');

    const lessonId = z.uuid().safeParse((await route.params).lessonId);
    if (!lessonId.success) throw new AppError('not_found');

    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
      throw new AppError('validation');
    }

    const body = speakBackRequestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new AppError('validation');

    const grade = await gradeLessonSpeakBack(
      ctx,
      lessonId.data,
      body.data.answer,
      undefined,
      request.signal,
    );

    return Response.json(grade, { status: 200, headers: privateHeaders });
  });
}
