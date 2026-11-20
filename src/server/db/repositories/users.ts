import { defaultInterviewSettings, type InterviewSettings } from '../../../lib/interviews';
import type { ServiceContext } from '../../services/context';
import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { interviewSettings, users } from '../schema';

export async function findOwnerProfile(db: Pick<Db, 'select'>, ownerId: string) {
  const [profile] = await db
    .select({ id: users.id, email: users.email, displayName: users.displayName, role: users.role })
    .from(users)
    .where(eq(users.id, ownerId));
  return profile;
}

export async function readInterviewSettings({
  db,
  ownerId,
}: ServiceContext): Promise<InterviewSettings> {
  const [row] = await db
    .select({
      mainQuestionCount: interviewSettings.mainQuestionCount,
      maxFollowUps: interviewSettings.maxFollowUps,
    })
    .from(interviewSettings)
    .where(eq(interviewSettings.ownerId, ownerId));
  return row ?? { ...defaultInterviewSettings };
}

export async function writeInterviewSettings(
  { db, ownerId }: ServiceContext,
  settings: InterviewSettings,
) {
  await db
    .insert(interviewSettings)
    .values({ ownerId, ...settings })
    .onConflictDoUpdate({ target: interviewSettings.ownerId, set: settings });
}
