import { narrationSettingsSchema, type NarrationSettings } from '../../lib/narration';
import { interviewSettingsSchema, type InterviewSettings } from '../../lib/interviews';
import {
  findOwnerProfile,
  writeInterviewSettings,
  writeNarrationSettings,
} from '../db/repositories/users';
import type { ServiceContext } from './context';

export async function getAccountProfile(ctx: ServiceContext, accountId: string) {
  if (accountId !== ctx.ownerId) return undefined;
  return findOwnerProfile(ctx.db, ctx.ownerId);
}

export { readInterviewSettings as getInterviewSettings } from '../db/repositories/users';
export async function saveInterviewSettings(ctx: ServiceContext, settings: InterviewSettings) {
  await writeInterviewSettings(ctx, interviewSettingsSchema.parse(settings));
}

export { readNarrationSettings as getNarrationSettings } from '../db/repositories/users';
export async function saveNarrationSettings(ctx: ServiceContext, settings: NarrationSettings) {
  await writeNarrationSettings(ctx, narrationSettingsSchema.parse(settings));
}
