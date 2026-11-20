import { z } from 'zod';
import { getOwnerContext } from '@/server/next/auth';
import { getAccountProfile } from '@/server/services/account';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, route: RouteContext<'/api/accounts/[accountId]'>) {
  const ctx = await getOwnerContext(request.headers);
  if (!ctx) return Response.json({ error: '请先登录。' }, { status: 401, headers });
  const id = z
    .uuid()
    .toLowerCase()
    .safeParse((await route.params).accountId);
  const profile = id.success ? await getAccountProfile(ctx, id.data) : undefined;
  if (!profile) return Response.json({ error: '账户不存在。' }, { status: 404, headers });
  return Response.json(profile, { headers });
}
