import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';

export const CUPOLA_ROLES = ['owner', 'editor', 'viewer'] as const;
export type CupolaRole = (typeof CUPOLA_ROLES)[number];

export const cupolas = sqliteTable(
  'cupolas',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    isPersonal: integer('is_personal', { mode: 'boolean' }).notNull().default(false),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('cupolas_personal_uq')
      .on(t.userId)
      .where(sql`"is_personal" = 1 and "deleted_at" is null`),
    index('cupolas_name_idx').on(t.userId, t.name).where(notDeletedSql),
    check('cupolas_personal_ck', sql`"is_personal" in (0, 1)`),
  ],
);

export const cupolaMembers = sqliteTable(
  'cupola_members',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id')
      .notNull()
      .references(() => cupolas.id),
    role: text('role', { enum: CUPOLA_ROLES }).notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('cupola_members_uq').on(t.cupolaId, t.userId).where(notDeletedSql),
    index('cupola_members_user_idx').on(t.userId, t.cupolaId).where(notDeletedSql),
    uniqueIndex('cupola_members_owner_uq')
      .on(t.cupolaId)
      .where(sql`"role" = 'owner' and "deleted_at" is null`),
    enumCheck('cupola_members_role_ck', 'role', CUPOLA_ROLES),
  ],
);

export type Cupola = typeof cupolas.$inferSelect;
export type NewCupola = typeof cupolas.$inferInsert;
export type CupolaMember = typeof cupolaMembers.$inferSelect;
export type NewCupolaMember = typeof cupolaMembers.$inferInsert;
