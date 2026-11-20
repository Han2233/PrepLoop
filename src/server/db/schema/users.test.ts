import { getTableConfig, pgTable } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { ownerIdColumn, users } from './users';

it('defines ownerId as a required UUID referencing the account primary key', () => {
  const records = pgTable('owned_records', { ownerId: ownerIdColumn() });
  const [foreignKey] = getTableConfig(records).foreignKeys;

  expect(records.ownerId.getSQLType()).toBe('uuid');
  expect(records.ownerId.notNull).toBe(true);
  expect(foreignKey?.reference().columns).toEqual([records.ownerId]);
  expect(foreignKey?.reference().foreignColumns).toEqual([users.id]);
});
