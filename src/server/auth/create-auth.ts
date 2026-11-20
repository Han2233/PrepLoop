import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { BetterAuthPlugin } from 'better-auth';
import { betterAuth } from 'better-auth/minimal';
import type { AppDatabase } from '../db/client';
import { accounts, sessions, users, verifications } from '../db/schema';
import type { requireAuthSettings } from '../env';

export function createAuth(
  db: AppDatabase,
  settings: ReturnType<typeof requireAuthSettings> & { autoSignIn?: boolean },
  plugins: BetterAuthPlugin[] = [],
) {
  return betterAuth({
    appName: 'PrepLoop',
    baseURL: settings.baseURL,
    secret: settings.secret,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: users, account: accounts, session: sessions, verification: verifications },
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !settings.allowSignUp,
      autoSignIn: settings.autoSignIn ?? true,
    },
    user: { fields: { name: 'displayName' } },
    session: { fields: { userId: 'ownerId' } },
    account: { fields: { userId: 'ownerId', password: 'passwordHash' } },
    advanced: { database: { generateId: 'uuid' } },
    telemetry: { enabled: false },
    plugins,
  });
}
