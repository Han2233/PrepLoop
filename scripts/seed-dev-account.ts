import { loadEnvConfig } from '@next/env';
import { credentialsSchema } from '../src/lib/auth-form';
import { seedDevelopmentAccount } from '../src/server/auth/seed-development-account';
import { getDb } from '../src/server/db/client';
import { getEnv, requireAuthSettings } from '../src/server/env';

async function main() {
  loadEnvConfig(process.cwd());
  const env = getEnv();
  if (env.NODE_ENV === 'production')
    throw new Error('The development seed is only available locally.');
  const input = credentialsSchema.safeParse({
    email: env.DEV_SEED_EMAIL,
    password: env.DEV_SEED_PASSWORD,
  });
  if (!input.success)
    throw new Error('Set DEV_SEED_EMAIL and an 8–128 character DEV_SEED_PASSWORD in .env.local.');
  const settings = requireAuthSettings(env);
  const db = getDb();
  let hasPassword: boolean;
  try {
    hasPassword = await seedDevelopmentAccount(db, settings, input.data);
  } catch {
    throw new Error('Unable to prepare the account. Check the database connection and migrations.');
  } finally {
    await db.$client.end();
  }
  if (!hasPassword)
    throw new Error('This profile has no password. Choose a different DEV_SEED_EMAIL.');
  console.info('Development account prepared. Existing credentials are preserved.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Account setup failed.');
  process.exitCode = 1;
});
