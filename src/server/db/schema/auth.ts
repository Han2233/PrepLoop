import { index, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { idColumn, timestampColumns } from './columns';
import { ownerIdColumn } from './users';

export const sessions = pgTable(
  'sessions',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    ...timestampColumns(),
  },
  (table) => [index('sessions_owner_idx').on(table.ownerId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    passwordHash: text(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    scope: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (table) => [
    index('accounts_owner_idx').on(table.ownerId),
    unique('accounts_provider_identity').on(table.providerId, table.accountId),
  ],
);

export const verifications = pgTable(
  'verifications',
  {
    id: idColumn(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestampColumns(),
  },
  (table) => [index('verifications_identifier_idx').on(table.identifier)],
);
