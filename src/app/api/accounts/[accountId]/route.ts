import { z } from 'zod';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { getAccountProfile } from '@/server/services/account';

export async function GET(request: Request, route: RouteContext<'/api/accounts/[accountId]'>) {
  return withApiErrors(request, 'account.read', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    const id = z
      .uuid()
      .toLowerCase()
      .safeParse((await route.params).accountId);
    const profile = id.success ? await getAccountProfile(ctx, id.data) : undefined;
    if (!profile) throw new AppError('account_not_found');
    return Response.json(profile, { headers: privateHeaders });
  });
}
