import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { getDb } from '../src/server/db/client';

async function main() {
  const db = getDb();
  try {
    await migrate(db, { migrationsFolder: './drizzle' });
  } finally {
    await db.$client.end();
  }
}

main().catch(() => {
  console.error('Database migration failed. Check the connection and schema.');
  process.exitCode = 1;
});
