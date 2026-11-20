import { interviewSettingsSchema, type InterviewSettings } from '../../lib/interviews';
import { findOwnerProfile, writeInterviewSettings } from '../db/repositories/users';
import type { ServiceContext } from './context';

export async function getAccountProfile(ctx: ServiceContext, accountId: string) {
  if (accountId !== ctx.ownerId) return undefined;
  return findOwnerProfile(ctx.db, ctx.ownerId);
}

export { readInterviewSettings as getInterviewSettings } from '../db/repositories/users';
export async function saveInterviewSettings(ctx: ServiceContext, settings: InterviewSettings) {
  await writeInterviewSettings(ctx, interviewSettingsSchema.parse(settings));
}
