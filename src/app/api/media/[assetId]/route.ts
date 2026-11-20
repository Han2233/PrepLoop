import { withApiErrors } from '@/server/next/api-errors';
import { downloadMedia } from '@/server/next/media';

export async function GET(request: Request, route: RouteContext<'/api/media/[assetId]'>) {
  return withApiErrors(request, 'media.download', async () =>
    downloadMedia(request, (await route.params).assetId),
  );
}
export const HEAD = GET;
