import { pgTable, text } from 'drizzle-orm/pg-core';
import { ownerIdColumn } from './users';

export const deepseekKeys = pgTable('deepseek_keys', {
  ownerId: ownerIdColumn().primaryKey(),
  encryptedKey: text().notNull(),
  suffix: text().notNull(),
});
