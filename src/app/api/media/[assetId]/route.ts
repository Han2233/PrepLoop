import { downloadMedia } from '@/server/next/media';

export async function GET(request: Request, route: RouteContext<'/api/media/[assetId]'>) {
  return downloadMedia(request, (await route.params).assetId);
}
export const HEAD = GET;
