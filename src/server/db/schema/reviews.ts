import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  type PgTableExtraConfigValue,
} from 'drizzle-orm/pg-core';
import type { ReviewResult } from '../../pipelines/review';
import type { ProductReviewResult } from '../../pipelines/review/product-review';
import type { ReviewerMaterials, ReviewProposal } from '../../agents/reviewer/schema';
import type { ActionType, RouteSkillArea } from '../../domain/review-actions';
import { idColumn } from './columns';
import { transcriptRevisions, qaItems } from './interviews';
import { projectDocuments } from './project-documents';
import { projects } from './projects';
import { ownerIdColumn } from './users';

type Verified = ReviewResult['verified'][number];

export const reviews = pgTable(
  'reviews',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    interviewId: uuid().notNull(),
    revisionId: uuid().notNull(),
    idempotencyKey: text().notNull(),
    status: text().$type<'generating' | 'completed'>().notNull().default('generating'),
    resumeId: uuid(),
    jdId: uuid(),
    roleId: text().notNull(),
    roleConfigVersion: text().notNull(),
    rubricVersion: text().notNull(),
    questionsVersion: text().notNull(),
    promptRefs: jsonb().$type<{ generate: string; verify: string }>().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('reviews_owner_project_id').on(t.ownerId, t.projectId, t.id),
    unique('reviews_owner_key').on(t.ownerId, t.idempotencyKey),
    unique('reviews_owner_revision_id').on(t.ownerId, t.revisionId, t.id),
    foreignKey({
      name: 'reviews_revision_fk',
      columns: [t.ownerId, t.interviewId, t.revisionId],
      foreignColumns: [
        transcriptRevisions.ownerId,
        transcriptRevisions.interviewId,
        transcriptRevisions.id,
      ],
    }),
    foreignKey({
      name: 'reviews_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
    ...[t.resumeId, t.jdId].map((col) =>
      foreignKey({
        name: 'reviews_' + col.name + '_document',
        columns: [t.ownerId, t.projectId, col],
        foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
      }),
    ),
    index('reviews_project_time').on(t.ownerId, t.projectId, t.completedAt),
  ],
);

export const reviewItems = pgTable(
  'review_items',
  {
    ownerId: ownerIdColumn(),
    reviewId: uuid().notNull(),
    revisionId: uuid().notNull(),
    qaItemId: uuid().notNull(),
    status: text().$type<ReviewResult['status']>().notNull(),
    criteria: jsonb().$type<ReviewerMaterials['criteria']>().notNull(),
    retrievalSnapshot: jsonb().$type<ReviewResult['retrieval']>().notNull(),
    calls: jsonb().$type<ReviewResult['calls'] | ProductReviewResult['calls']>().notNull(),
  },
  (t) => [
    unique('review_items_owner_review_qa').on(t.ownerId, t.reviewId, t.qaItemId),
    foreignKey({
      name: 'review_items_review_fk',
      columns: [t.ownerId, t.revisionId, t.reviewId],
      foreignColumns: [reviews.ownerId, reviews.revisionId, reviews.id],
    }),
    foreignKey({
      name: 'review_items_qa_fk',
      columns: [t.revisionId, t.qaItemId],
      foreignColumns: [qaItems.revisionId, qaItems.id],
    }),
  ],
);

export const findings = pgTable(
  'findings',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    reviewId: uuid().notNull(),
    qaItemId: uuid().notNull(),
    stage: text().$type<'draft' | 'verified'>().notNull(),
    draftFindingId: uuid(),
    proposal: jsonb().$type<ReviewProposal>(),
    decision: jsonb().$type<Verified['decision']>(),
    finding: jsonb().$type<NonNullable<Verified['finding']>>(),
    validationErrors: jsonb().$type<string[]>().notNull(),
    verdict: text().$type<Verified['verdict']>(),
    verdictReason: text(),
    nextAction: jsonb().$type<NonNullable<Verified['nextAction']>>(),
  },
  (t): PgTableExtraConfigValue[] => [
    unique('findings_owner_id').on(t.ownerId, t.id),
    unique('findings_item_id').on(t.ownerId, t.reviewId, t.qaItemId, t.id),
    unique('findings_verified_draft').on(t.draftFindingId),
    foreignKey({
      name: 'findings_item_fk',
      columns: [t.ownerId, t.reviewId, t.qaItemId],
      foreignColumns: [reviewItems.ownerId, reviewItems.reviewId, reviewItems.qaItemId],
    }),
    foreignKey({
      name: 'findings_draft_fk',
      columns: [t.ownerId, t.reviewId, t.qaItemId, t.draftFindingId],
      foreignColumns: [t.ownerId, t.reviewId, t.qaItemId, t.id],
    }),
    check(
      'findings_stage',
      sql`(${t.stage} = 'draft' and ${t.proposal} is not null and ${t.draftFindingId} is null and ${t.verdict} is null) or (${t.stage} = 'verified' and ${t.draftFindingId} is not null and ${t.decision} is not null and ${t.verdict} is not null)`,
    ),
  ],
);

export const learningTasks = pgTable(
  'learning_tasks',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    skillId: text().notNull(),
    origin: text().$type<'finding' | 'checklist'>().notNull(),
    originFindingId: uuid(),
    activity: text().$type<NonNullable<Verified['nextAction']>['type']>().notNull(),
    instruction: text().notNull(),
    status: text().$type<'pending' | 'completed' | 'resolved'>().notNull().default('pending'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** The retake review that showed the skill again without a remaining gap (O1-17). */
    resolvedByReviewId: uuid(),
    resolvedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique('learning_tasks_owner_project_id').on(t.ownerId, t.projectId, t.id),
    foreignKey({
      name: 'learning_tasks_resolved_review_fk',
      columns: [t.ownerId, t.projectId, t.resolvedByReviewId],
      foreignColumns: [reviews.ownerId, reviews.projectId, reviews.id],
    }),
    check(
      'learning_tasks_resolution',
      sql`(${t.status} = 'resolved') = (${t.resolvedByReviewId} is not null and ${t.resolvedAt} is not null)`,
    ),
    unique('learning_tasks_origin_finding').on(t.ownerId, t.originFindingId),
    foreignKey({
      name: 'learning_tasks_finding_fk',
      columns: [t.ownerId, t.originFindingId],
      foreignColumns: [findings.ownerId, findings.id],
    }),
    foreignKey({
      name: 'learning_tasks_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
  ],
);

/**
 * The learning planner's order of one review's follow-up actions with a reason for each (O1-17).
 * Append-only; the route the order was based on is kept with it.
 */
export const actionPlans = pgTable(
  'action_plans',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    reviewId: uuid().notNull(),
    routeVersion: text(),
    route: jsonb().$type<RouteSkillArea[]>(),
    items: jsonb()
      .$type<
        {
          key: string;
          activity: ActionType;
          skillId: string;
          findingIds: string[];
          reason: string;
        }[]
      >()
      .notNull(),
    promptRef: text().notNull(),
    model: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('action_plans_owner_review_prompt').on(t.ownerId, t.reviewId, t.promptRef),
    foreignKey({
      name: 'action_plans_review_fk',
      columns: [t.ownerId, t.projectId, t.reviewId],
      foreignColumns: [reviews.ownerId, reviews.projectId, reviews.id],
    }),
    check('action_plans_route', sql`(${t.routeVersion} is null) = (${t.route} is null)`),
  ],
);
