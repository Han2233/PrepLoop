import { foreignKey, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { SupplementKind } from '../../../lib/fact-supplement';
import type { SupplementAnalysis } from '../../agents/reviewer/supplement';
import { idColumn } from './columns';
import { findings, reviews } from './reviews';
import { ownerIdColumn } from './users';

export const factSupplements = pgTable(
  'fact_supplements',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    reviewId: uuid().notNull(),
    qaItemId: uuid().notNull(),
    findingId: uuid().notNull(),
    skillId: text(),
    kind: text().$type<SupplementKind>().notNull(),
    text: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
    analysis: jsonb().$type<SupplementAnalysis>(),
  },
  (t) => [
    foreignKey({
      name: 'supplement_source_finding',
      columns: [t.ownerId, t.reviewId, t.qaItemId, t.findingId],
      foreignColumns: [findings.ownerId, findings.reviewId, findings.qaItemId, findings.id],
    }),
    foreignKey({
      name: 'supplement_project_review',
      columns: [t.ownerId, t.projectId, t.reviewId],
      foreignColumns: [reviews.ownerId, reviews.projectId, reviews.id],
    }),
    index('supplements_question_history').on(t.ownerId, t.projectId, t.qaItemId, t.createdAt),
  ],
);
