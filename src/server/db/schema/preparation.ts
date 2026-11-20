import {
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { PrepItem } from '../../../lib/prep-checklist';
import type {
  AnswerEvidence,
  IssueType,
  SkillObservationKind,
  VerificationVerdict,
} from '../../../lib/review-status';
import { idColumn } from './columns';
import { llmCalls } from './llm-calls';
import { projectDocuments } from './project-documents';
import { projects } from './projects';
import { ownerIdColumn } from './users';

export const prepChecklists = pgTable(
  'prep_checklists',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    resumeId: uuid().notNull(),
    jdId: uuid().notNull(),
    roleConfigVersion: text().notNull(),
    promptVersion: text().notNull(),
    items: jsonb().$type<PrepItem[]>().notNull(),
    llmCallId: uuid()
      .notNull()
      .references(() => llmCalls.id),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('prep_checklists_versions').on(
      t.ownerId,
      t.projectId,
      t.resumeId,
      t.jdId,
      t.roleConfigVersion,
      t.promptVersion,
    ),
    index('prep_checklists_owner_project_time').on(t.ownerId, t.projectId, t.createdAt),
    foreignKey({
      name: 'prep_checklists_resume_fk',
      columns: [t.ownerId, t.projectId, t.resumeId],
      foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
    }),
    foreignKey({
      name: 'prep_checklists_jd_fk',
      columns: [t.ownerId, t.projectId, t.jdId],
      foreignColumns: [projectDocuments.ownerId, projectDocuments.projectId, projectDocuments.id],
    }),
  ],
);

export const skillObservations = pgTable(
  'skill_observations',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    skillId: text().notNull(),
    kind: text().$type<SkillObservationKind>().notNull(),
    sourceType: text().notNull(),
    sourceId: uuid().notNull(),
    summary: text().notNull(),
    verdict: text().$type<VerificationVerdict>(),
    issueType: text().$type<IssueType>(),
    answeredAt: timestamp({ withTimezone: true }),
    answerEvidence: jsonb().$type<AnswerEvidence>(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('skill_observations_source_skill').on(
      t.ownerId,
      t.projectId,
      t.skillId,
      t.kind,
      t.sourceType,
      t.sourceId,
    ),
    foreignKey({
      name: 'skill_observations_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
  ],
);
