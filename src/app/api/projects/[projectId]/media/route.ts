import { uploadMedia } from '@/server/next/media';

export async function POST(
  request: Request,
  route: RouteContext<'/api/projects/[projectId]/media'>,
) {
  return uploadMedia(request, (await route.params).projectId);
}
