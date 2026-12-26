import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import { defaultNarration, type NarrationSettings } from '../../../lib/narration';
import { followUpRange, mainQuestionRange } from '../../../lib/interviews';
import type { InterviewState, InterviewStatus } from '../../domain/interview-state';
import { idColumn } from './columns';
import { mediaAssets } from './media-assets';
import { reviewItems } from './reviews';
import { projects } from './projects';
import { projectDocuments } from './project-documents';
import { ownerIdColumn } from './users';

export const interviews = pgTable(
  'interviews',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    source: text().notNull(),
    status: text().$type<InterviewStatus>().notNull(),
    state: jsonb().$type<InterviewState>().notNull(),
    version: integer().notNull().default(1),
    resumeId: uuid(),
    jdId: uuid(),
    startedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('interviews_owner_id').on(t.ownerId, t.id),
    index('interviews_project_time').on(t.ownerId, t.projectId, t.startedAt),
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
    ...[t.resumeId, t.jdId].map((col) =>
      foreignKey({
        name: 'interviews_' + col.name + '_document',
        columns: [t.ownerId, t.projectId, col],
        foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
      }),
    ),
  ],
);

export const transcripts = pgTable(
  'transcripts',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    interviewId: uuid().notNull().unique(),
    mediaAssetId: uuid().notNull().unique(),
    provider: text().notNull(),
    providerTaskId: text(),
    status: text().$type<'queued' | 'submitting' | 'processing' | 'ready'>().notNull(),
    rawResult: jsonb().$type<Record<string, unknown>>(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('transcripts_owner_interview_id').on(t.ownerId, t.interviewId, t.id),
    foreignKey({
      name: 'transcripts_interview',
      columns: [t.ownerId, t.interviewId],
      foreignColumns: [interviews.ownerId, interviews.id],
    }),
    foreignKey({
      name: 'transcripts_recording',
      columns: [t.ownerId, t.projectId, t.mediaAssetId],
      foreignColumns: [mediaAssets.ownerId, mediaAssets.projectId, mediaAssets.id],
    }),
  ],
);

export const transcriptRevisions = pgTable(
  'transcript_revisions',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    interviewId: uuid().notNull(),
    transcriptId: uuid(),
    revisionNo: integer().notNull(),
    basedOnRevisionId: uuid(),
    editHash: text(),
    kind: text().notNull(),
    confirmedForReviewAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'revision_parent',
      columns: [t.ownerId, t.interviewId, t.basedOnRevisionId],
      foreignColumns: [t.ownerId, t.interviewId, t.id],
    }),
    foreignKey({
      columns: [t.ownerId, t.interviewId],
      foreignColumns: [interviews.ownerId, interviews.id],
    }),
    foreignKey({
      name: 'revision_transcript',
      columns: [t.ownerId, t.interviewId, t.transcriptId],
      foreignColumns: [transcripts.ownerId, transcripts.interviewId, transcripts.id],
    }),
    unique('transcript_revisions_number').on(t.interviewId, t.revisionNo),
    unique('transcript_revisions_owner_interview_id').on(t.ownerId, t.interviewId, t.id),
  ],
);

export const utterances = pgTable(
  'utterances',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    interviewId: uuid().notNull(),
    revisionId: uuid().notNull(),
    seq: integer().notNull(),
    speakerLabel: text(),
    speakerRole: text().notNull(),
    text: text().notNull(),
    timingPrecision: text().notNull(),
    startMs: integer(),
    endMs: integer(),
  },
  (t) => [
    unique('utterances_sequence').on(t.revisionId, t.seq),
    foreignKey({
      name: 'utterances_revision',
      columns: [t.ownerId, t.interviewId, t.revisionId],
      foreignColumns: [
        transcriptRevisions.ownerId,
        transcriptRevisions.interviewId,
        transcriptRevisions.id,
      ],
    }),
  ],
);

export const qaItems = pgTable(
  'qa_items',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    interviewId: uuid().notNull(),
    revisionId: uuid().notNull(),
    seq: integer().notNull(),
    parentQaItemId: uuid(),
    retakeOfQaItemId: uuid(),
    retakeOfReviewId: uuid(),
    followUpIndex: integer().notNull(),
    skillIds: text().array().notNull(),
    questionTemplateId: text(),
    questionUtteranceIds: uuid().array().notNull(),
    answerUtteranceIds: uuid().array().notNull(),
  },
  (t): PgTableExtraConfigValue[] => [
    check(
      'qa_items_retake_pair',
      sql`(${t.retakeOfQaItemId} is null) = (${t.retakeOfReviewId} is null)`,
    ),
    foreignKey({
      name: 'qa_items_original_review_item',
      columns: [t.ownerId, t.retakeOfReviewId, t.retakeOfQaItemId],
      foreignColumns: [reviewItems.ownerId, reviewItems.reviewId, reviewItems.qaItemId],
    }),
    index('qa_items_original_review').on(t.ownerId, t.retakeOfReviewId, t.retakeOfQaItemId),
    unique('qa_items_sequence').on(t.revisionId, t.seq),
    unique('qa_items_revision_id').on(t.revisionId, t.id),
    foreignKey({
      name: 'qa_items_revision',
      columns: [t.ownerId, t.interviewId, t.revisionId],
      foreignColumns: [
        transcriptRevisions.ownerId,
        transcriptRevisions.interviewId,
        transcriptRevisions.id,
      ],
    }),
    foreignKey({
      name: 'qa_items_parent',
      columns: [t.revisionId, t.parentQaItemId],
      foreignColumns: [t.revisionId, t.id],
    }),
  ],
);

export const interviewSettings = pgTable(
  'interview_settings',
  {
    ownerId: ownerIdColumn().primaryKey(),
    mainQuestionCount: integer().notNull(),
    maxFollowUps: integer().notNull(),
    voice: text().$type<NarrationSettings['voice']>().default(defaultNarration.voice).notNull(),
    speed: text().$type<NarrationSettings['speed']>().default(defaultNarration.speed).notNull(),
    autoRead: boolean().default(defaultNarration.autoRead).notNull(),
    lessonPracticeChosen: boolean().default(false).notNull(),
    lessonPracticeEnabled: boolean().default(false).notNull(),
  },
  (t) => [
    check(
      'interview_settings_main_count',
      sql`${t.mainQuestionCount} between ${sql.raw(String(mainQuestionRange.min))} and ${sql.raw(String(mainQuestionRange.max))}`,
    ),
    check(
      'interview_settings_follow_ups',
      sql`${t.maxFollowUps} between ${sql.raw(String(followUpRange.min))} and ${sql.raw(String(followUpRange.max))}`,
    ),
  ],
);
