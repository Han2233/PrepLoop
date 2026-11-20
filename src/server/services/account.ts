import { findOwnerProfile } from '../db/repositories/users';
import type { ServiceContext } from './context';

export async function getAccountProfile(ctx: ServiceContext, accountId: string) {
  if (accountId !== ctx.ownerId) return undefined;
  return findOwnerProfile(ctx.db, ctx.ownerId);
}
