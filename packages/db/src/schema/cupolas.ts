import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';

/**
 * Cúpulas (fase 6, seção 3.1): o espaço com dono e membros onde vivem os projetos.
 * Toda pessoa tem uma cúpula pessoal (`is_personal = 1`), criada na migração `0013`
 * para o usuário existente; o domínio (`ensurePersonal`) cobre usuário novo e base
 * restaurada sem a linha. A semeadura reutilizável mora em `projects-seed.ts`.
 */

/** Papel de uma pessoa na cúpula inteira, não por projeto (2.1). */
export const CUPOLA_ROLES = ['owner', 'editor', 'viewer'] as const;
export type CupolaRole = (typeof CUPOLA_ROLES)[number];

/** Cúpula: `user_id` é o dono; `cupola_members` guarda o papel de cada pessoa. */
export const cupolas = sqliteTable(
  'cupolas',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    isPersonal: integer('is_personal', { mode: 'boolean' }).notNull().default(false),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    // Uma cúpula pessoal viva por dono (3.1).
    uniqueIndex('cupolas_personal_uq')
      .on(t.userId)
      .where(sql`"is_personal" = 1 and "deleted_at" is null`),
    index('cupolas_name_idx').on(t.userId, t.name).where(notDeletedSql),
    check('cupolas_personal_ck', sql`"is_personal" in (0, 1)`),
  ],
);

/**
 * Papel de cada membro na cúpula (2.1). Aqui `user_id` é **o membro**, não o dono da
 * linha de dados; o dono da cúpula é `cupolas.user_id` e também tem linha `owner`.
 */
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
    // A mesma pessoa entra uma vez por cúpula.
    uniqueIndex('cupola_members_uq').on(t.cupolaId, t.userId).where(notDeletedSql),
    index('cupola_members_user_idx').on(t.userId, t.cupolaId).where(notDeletedSql),
    // Uma cúpula tem um dono só.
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
