import {
  boolean,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Lesson, LessonSource } from '../../../lib/lesson';
import type { LessonRetrievalSnapshot } from '../../retrieval/retrieval-snapshot';
import { idColumn } from './columns';
import { projects } from './projects';
import { learningTasks } from './reviews';
import { ownerIdColumn } from './users';

export const lessons = pgTable(
  'lessons',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    projectId: uuid().notNull(),
    skillId: text().notNull(),
    learningTaskId: uuid(),
    source: jsonb().$type<LessonSource>().notNull(),
    roleConfigVersion: text().notNull(),
    content: jsonb().$type<Lesson>().notNull(),
    retrieval: jsonb().$type<LessonRetrievalSnapshot>().notNull(),
    promptRef: text().notNull(),
    model: text().notNull(),
    idempotencyKey: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('lessons_owner_id').on(t.ownerId, t.id),
    unique('lessons_owner_key').on(t.ownerId, t.idempotencyKey),
    foreignKey({
      name: 'lessons_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
    foreignKey({
      name: 'lessons_task_fk',
      columns: [t.ownerId, t.projectId, t.learningTaskId],
      foreignColumns: [learningTasks.ownerId, learningTasks.projectId, learningTasks.id],
    }),
  ],
);

export const lessonStepAnswers = pgTable(
  'lesson_step_answers',
  {
    ownerId: ownerIdColumn(),
    lessonId: uuid().notNull(),
    stepId: text().notNull(),
    response: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.lessonId, t.stepId] }),
    foreignKey({
      name: 'lesson_step_answers_lesson_fk',
      columns: [t.ownerId, t.lessonId],
      foreignColumns: [lessons.ownerId, lessons.id],
    }),
  ],
);

/**
 * Where the learner currently is in one lesson (O1-26). A position the learner overwrites as they
 * read, never evidence of learning: it does not change skill status or retest requirements.
 */
export const lessonProgress = pgTable(
  'lesson_progress',
  {
    ownerId: ownerIdColumn(),
    lessonId: uuid().notNull(),
    /** A step id of the lesson, or `practice` for the closing practice page. */
    stepId: text().notNull(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.lessonId] }),
    foreignKey({
      name: 'lesson_progress_lesson_fk',
      columns: [t.ownerId, t.lessonId],
      foreignColumns: [lessons.ownerId, lessons.id],
    }),
  ],
);

export const lessonMessages = pgTable(
  'lesson_messages',
  {
    ownerId: ownerIdColumn(),
    lessonId: uuid().notNull(),
    turnId: uuid().notNull(),
    stepId: text().notNull(),
    role: text().$type<'user' | 'assistant'>().notNull(),
    content: text().notNull(),
    citedPassageIds: text().array().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.lessonId, t.turnId, t.role] }),
    foreignKey({
      name: 'lesson_messages_lesson_fk',
      columns: [t.ownerId, t.lessonId],
      foreignColumns: [lessons.ownerId, lessons.id],
    }),
  ],
);

export const practiceAttempts = pgTable(
  'practice_attempts',
  {
    ownerId: ownerIdColumn(),
    lessonId: uuid().notNull(),
    attemptId: uuid().notNull(),
    itemIndex: integer().notNull(),
    stepId: text(),
    previousAttemptId: uuid(),
    retrySuggested: boolean().notNull().default(false),
    response: text().notNull(),
    isCorrect: boolean(),
    feedback: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.lessonId, t.attemptId] }),
    foreignKey({
      name: 'practice_attempts_lesson_fk',
      columns: [t.ownerId, t.lessonId],
      foreignColumns: [lessons.ownerId, lessons.id],
    }),
  ],
);

// Extra practice never rewrites a published lesson. The first verified variant is immutable.
export const lessonPractice = pgTable(
  'lesson_practice',
  {
    ownerId: ownerIdColumn(),
    lessonId: uuid().notNull(),
    enabled: boolean(),
    digest: text().notNull(),
    variant: jsonb(),
    requestId: uuid(),
    startedAt: timestamp({ withTimezone: true }),
    reason: text(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.lessonId] }),
    foreignKey({
      name: 'lesson_practice_lesson_fk',
      columns: [t.ownerId, t.lessonId],
      foreignColumns: [lessons.ownerId, lessons.id],
    }),
  ],
);
