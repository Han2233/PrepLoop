import {
  foreignKey,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Lesson, LessonSource } from '../../../lib/lesson';
import type { RetrievalSnapshot } from '../../retrieval/retrieval-snapshot';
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
    retrieval: jsonb().$type<RetrievalSnapshot>().notNull(),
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
