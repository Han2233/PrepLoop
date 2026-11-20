import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { test } from 'vitest';
import * as schema from '../schema';

const migrationsFolder = fileURLToPath(new URL('../../../../drizzle/', import.meta.url));

export const databaseTest = test.extend('db', async ({ onTestFinished }) => {
  const client = await PGlite.create();
  onTestFinished(() => client.close());

  const db = drizzle({ client, schema, casing: 'snake_case' });
  await migrate(db, { migrationsFolder });
  return db;
});
