import { recordingIds } from '@/lib/recordings';
import { AppError } from '@/server/errors';
import { getOwnerContext } from '@/server/next/auth';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { uploadRecording } from '@/server/services/media';

export async function PUT(
  request: Request,
  route: RouteContext<'/api/projects/[projectId]/recordings/[interviewId]'>,
) {
  return withApiErrors(request, 'media.upload', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    const ids = recordingIds.safeParse(await route.params);
    if (!ids.success) throw new AppError('not_found');
    const asset = await uploadRecording(ctx, {
      projectId: ids.data.projectId,
      interviewId: ids.data.interviewId,
      body: request.body,
      consentConfirmed: request.headers.get('x-recording-consent') === 'true',
      contentType: request.headers.get('content-type'),
      contentLength: request.headers.get('content-length'),
    });
    if (!asset) throw new AppError('project_not_found');
    if (!asset.interviewId) throw new AppError('internal_error');
    return Response.json(
      { interviewId: asset.interviewId },
      { status: 202, headers: privateHeaders },
    );
  });
}
