import {
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { materialKinds } from '../../../lib/personal-materials';
import { idColumn, timestampColumns } from './columns';
import { ownerIdColumn } from './users';
import { projects } from './projects';
import { jobs } from './jobs';

export const personalMaterials = pgTable(
  'personal_materials',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    title: text().notNull(),
    body: text().notNull(),
    digest: text().notNull(),
    enabled: boolean().notNull().default(true),
    projectId: uuid(),
    jobId: uuid().references(() => jobs.id),
    readyAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (t) => [
    unique('personal_materials_owner_id_id').on(t.ownerId, t.id),
    unique('personal_materials_owner_digest').on(t.ownerId, t.digest),
    foreignKey({
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }),
  ],
);

export const personalMaterialItems = pgTable(
  'personal_material_items',
  {
    id: idColumn(),
    ownerId: ownerIdColumn(),
    materialId: uuid().notNull(),
    kind: text().$type<(typeof materialKinds)[number]>().notNull(),
    focus: text().notNull(),
    family: text().notNull(),
    keywords: text().array().notNull(),
    quote: text().notNull(),
    offset: integer().notNull(),
    enabled: boolean().notNull().default(true),
  },
  (t) => [
    foreignKey({
      columns: [t.ownerId, t.materialId],
      foreignColumns: [personalMaterials.ownerId, personalMaterials.id],
    }),
    unique('personal_material_items_excerpt').on(
      t.ownerId,
      t.materialId,
      t.offset,
      t.kind,
      t.focus,
    ),
    index('personal_material_items_owner_family').on(t.ownerId, t.family),
  ],
);
