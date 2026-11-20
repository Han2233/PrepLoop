import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { documentKinds } from '../../../lib/project-documents';
import { idColumn } from './columns';
import { mediaAssets } from './media-assets';
import { projects } from './projects';
import { ownerIdColumn } from './users';

export const projectDocumentKind = pgEnum('project_document_kind', documentKinds);
export const projectDocuments = pgTable(
  'project_documents',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    kind: projectDocumentKind().notNull(),
    versionNo: integer().notNull(),
    text: text().notNull(),
    sourceAssetId: uuid(),
    sourceName: text(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('project_documents_owner_project_id').on(t.ownerId, t.projectId, t.id),
    unique('project_documents_version').on(t.ownerId, t.projectId, t.kind, t.versionNo),
    foreignKey({
      name: 'project_documents_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
    foreignKey({
      name: 'project_documents_source_fk',
      columns: [t.ownerId, t.projectId, t.sourceAssetId],
      foreignColumns: [mediaAssets.ownerId, mediaAssets.projectId, mediaAssets.id],
    }),
    check('project_documents_valid_version', sql`${t.versionNo} > 0`),
    check(
      'project_documents_source_name',
      sql`(${t.sourceAssetId} IS NULL) = (${t.sourceName} IS NULL)`,
    ),
  ],
);
