import { z } from 'zod';
import { lessonPath, lessonSourceSchema } from '@/lib/lesson';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { requestLesson } from '@/server/services/lessons';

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
    const jobId = await requestLesson(ctx, project.data, source.data);
    return Response.json(
      { jobId, lessonId: jobId, path: lessonPath(project.data, jobId) },
      { status: 202, headers: privateHeaders },
    );
  });
}
