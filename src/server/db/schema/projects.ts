import { pgTable, text, unique } from 'drizzle-orm/pg-core';
import { idColumn, timestampColumns } from './columns';
import { ownerIdColumn } from './users';

export const projects = pgTable(
  'projects',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    title: text().notNull(),
    roleId: text().notNull(),
    roleConfigVersion: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [unique('projects_owner_id_id').on(table.ownerId, table.id)],
);
