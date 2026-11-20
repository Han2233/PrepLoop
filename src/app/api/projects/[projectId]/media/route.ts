import { withApiErrors } from '@/server/next/api-errors';
import { uploadMedia } from '@/server/next/media';

export async function POST(
  request: Request,
  route: RouteContext<'/api/projects/[projectId]/media'>,
) {
  return withApiErrors(request, 'media.upload', async () =>
    uploadMedia(request, (await route.params).projectId),
  );
}
