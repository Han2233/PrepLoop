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

// Only superseded configurations live here. Active plans still use projects.intake_snapshot.
export const projectRouteVersions = pgTable(
  'project_route_versions',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    roleConfigVersion: text().notNull(),
    intakeSnapshot: jsonb().notNull(),
    materialTopics: jsonb().$type<MaterialHint[]>().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('route_versions_project_version').on(
      table.ownerId,
      table.projectId,
      table.roleConfigVersion,
    ),
    foreignKey({
      name: 'route_versions_project_fk',
      columns: [table.ownerId, table.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
  ],
);
