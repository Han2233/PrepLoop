import { z } from 'zod';
import { lessonPath, lessonSourceSchema } from '@/lib/lesson';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import {
  cancelLessonPreparation,
  requestLesson,
  preparationStatus,
} from '@/server/services/lessons';

export function POST(request: Request, route: RouteContext<'/api/projects/[projectId]/lessons'>) {
  return withApiErrors(request, 'lesson.generate', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');
    const project = z.uuid().safeParse((await route.params).projectId);
    if (!project.success) throw new AppError('not_found');
    if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
      throw new AppError('validation');
    const source = lessonSourceSchema.safeParse(await request.json().catch(() => null));
    if (!source.success) throw new AppError('validation');
    const delivery = z
      .enum(['open', 'public', 'prepare'])
      .safeParse(new URL(request.url).searchParams.get('delivery') ?? 'open');
    if (!delivery.success) throw new AppError('validation');
    const jobId =
      delivery.data === 'open'
        ? await requestLesson(ctx, project.data, source.data)
        : await requestLesson(ctx, project.data, source.data, delivery.data);
    return Response.json(
      { jobId, lessonId: jobId, path: lessonPath(project.data, jobId) },
      { status: delivery.data === 'public' ? 200 : 202, headers: privateHeaders },
    );
  });
}

export function GET(request: Request, route: RouteContext<'/api/projects/[projectId]/lessons'>) {
  return withApiErrors(request, 'lesson.generate', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    const project = z.uuid().safeParse((await route.params).projectId);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('preparation'));
    if (!project.success || !id.success) throw new AppError('not_found');
    return Response.json(await preparationStatus(ctx, project.data, id.data), {
      headers: privateHeaders,
    });
  });
}

export function DELETE(request: Request, route: RouteContext<'/api/projects/[projectId]/lessons'>) {
  return withApiErrors(request, 'lesson.generate', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');
    const project = z.uuid().safeParse((await route.params).projectId);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('preparation'));
    if (
      !project.success ||
      !id.success ||
      !(await cancelLessonPreparation(ctx, project.data, id.data))
    )
      throw new AppError('not_found');
    return new Response(null, { status: 204, headers: privateHeaders });
  });
}
