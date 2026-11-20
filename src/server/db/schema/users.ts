import { boolean, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { idColumn, timestampColumns } from './columns';

export const userRole = pgEnum('user_role', ['member', 'admin']);

export const users = pgTable('users', {
  id: idColumn(),
  email: text().notNull().unique(),
  emailVerified: boolean().default(false).notNull(),
  image: text(),
  displayName: text().notNull(),
  role: userRole().default('member').notNull(),
  ...timestampColumns(),
});

/** User-owned tables reference the account that defines their ownerId. */
export function ownerIdColumn() {
  return uuid()
    .notNull()
    .references(() => users.id);
}
