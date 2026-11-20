import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { idColumn, timestampColumns } from './columns';
import { projects } from './projects';
import { ownerIdColumn } from './users';

export const mediaAssetKind = pgEnum('media_asset_kind', [
  'recording',
  'answer_clip',
  'tts',
  'document',
]);
export const mediaAssets = pgTable(
  'media_assets',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    interviewId: uuid(),
    kind: mediaAssetKind().notNull(),
    storageKey: text().notNull().unique(),
    mimeType: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    durationMs: integer(),
    sha256: text().notNull(),
    consentConfirmedAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (table) => [
    foreignKey({
      name: 'media_assets_owner_project_fk',
      columns: [table.ownerId, table.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
    index('media_assets_owner_project_idx').on(table.ownerId, table.projectId),
    unique('media_assets_owner_project_id').on(table.ownerId, table.projectId, table.id),
    check('media_assets_positive_size', sql`${table.sizeBytes} > 0`),
    check('media_assets_duration', sql`${table.durationMs} >= 0`),
    check('media_assets_sha256', sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
    check(
      'media_assets_recording_consent',
      sql`${table.kind} <> 'recording' OR ${table.consentConfirmedAt} IS NOT NULL`,
    ),
  ],
);
