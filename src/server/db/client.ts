import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { requireDatabaseUrl } from '../env';
import * as schema from './schema';

function createDb(url: string) {
  const pool = new Pool({ connectionString: url });
  return drizzle({ client: pool, schema, casing: 'snake_case' });
}

export type Db = ReturnType<typeof createDb>;
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: Db | undefined;

/** Shared lazily-created database handle (one pool per process). */
export function getDb(): Db {
  db ??= createDb(requireDatabaseUrl());
  return db;
}
