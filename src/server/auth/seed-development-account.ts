import { and, eq, isNotNull } from 'drizzle-orm';
import type { Credentials } from '@/lib/auth-form';
import type { AppDatabase } from '../db/client';
import { accounts, users } from '../db/schema';
import type { requireAuthSettings } from '../env';
import { createAuth } from './create-auth';

/** A pre-existing profile without password credentials must never be claimed by the seed. */
export async function seedDevelopmentAccount(
  db: AppDatabase,
  settings: ReturnType<typeof requireAuthSettings>,
  credentials: Credentials,
) {
  const auth = createAuth(db, { ...settings, allowSignUp: true, autoSignIn: false });
  await auth.api.signUpEmail({ body: { ...credentials, name: 'Developer' } });
  const [credential] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .innerJoin(users, eq(accounts.ownerId, users.id))
    .where(
      and(
        eq(users.email, credentials.email),
        eq(accounts.providerId, 'credential'),
        isNotNull(accounts.passwordHash),
      ),
    )
    .limit(1);
  return Boolean(credential);
}
