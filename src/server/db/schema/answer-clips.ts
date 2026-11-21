import { sql } from 'drizzle-orm';
import { check, foreignKey, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { idColumn, timestampColumns } from './columns';
import { interviews } from './interviews';
import { mediaAssets } from './media-assets';
import { ownerIdColumn } from './users';

export const answerClips = pgTable(
  'answer_clips',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    interviewId: uuid().notNull(),
    seq: integer().notNull(),
    assetId: uuid().notNull().unique(),
    provider: text().notNull(),
    providerTaskId: text(),
    status: text().$type<'submitting' | 'processing' | 'ready' | 'failed'>().notNull(),
    transcript: text(),
    rawResult: jsonb().$type<Record<string, unknown>>(),
    ...timestampColumns(),
  },
  (t) => [
    foreignKey({
      name: 'answer_clips_media_fk',
      columns: [t.ownerId, t.projectId, t.assetId],
      foreignColumns: [mediaAssets.ownerId, mediaAssets.projectId, mediaAssets.id],
    }),
    foreignKey({
      name: 'answer_clips_interview_fk',
      columns: [t.ownerId, t.interviewId],
      foreignColumns: [interviews.ownerId, interviews.id],
    }),
    check('answer_clips_positive_seq', sql`${t.seq} > 0`),
  ],
);
