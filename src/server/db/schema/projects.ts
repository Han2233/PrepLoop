import {
  foreignKey,
  pgTable,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import type { MaterialHint } from '../../../lib/personal-materials';
import { idColumn, timestampColumns } from './columns';
import { projectDocuments } from './project-documents';
import { ownerIdColumn } from './users';

export const projects = pgTable(
  'projects',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    title: text().notNull(),
    roleId: text().notNull(),
    roleConfigVersion: text().notNull(),
    intakeGoal: text(),
    intakeSnapshot: jsonb(),
    materialTopics: jsonb().$type<MaterialHint[]>().notNull().default([]),
    roleLabel: text(),
    currentResumeId: uuid(),
    currentJdId: uuid(),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique('projects_owner_id_id').on(table.ownerId, table.id),
    foreignKey({
      name: 'projects_current_resume_fk',
      columns: [table.ownerId, table.id, table.currentResumeId],
      foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
    }),
    foreignKey({
      name: 'projects_current_jd_fk',
      columns: [table.ownerId, table.id, table.currentJdId],
      foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
    }),
  ],
);
