import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { PALETTES } from './palettes.ts';
import { cupolas } from './cupolas.ts';
import { pages } from './notes.ts';
import { lifeAreas } from './relations.ts';

/**
 * Projetos (fase 6, seção 3.1): status por cúpula, o projeto, seus marcos e a área da
 * vida que **cada membro** associa ao projeto. As tarefas do projeto são as tarefas da
 * fase 2 ligadas por `tasks.project_id`/`tasks.milestone_id` (3.2), não um modelo novo.
 */

/** Tipo fixo do status (2.3): o nome pode mudar, o tipo nunca. */
export const PROJECT_STATUS_KINDS = [
  'not_started',
  'active',
  'paused',
  'done',
  'cancelled',
] as const;
export type ProjectStatusKind = (typeof PROJECT_STATUS_KINDS)[number];

/** A mesma lista e o mesmo sentido da prioridade da tarefa (2.2). */
export const PROJECT_PRIORITIES = ['none', 'low', 'medium', 'high'] as const;
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];

/**
 * Lista inicial de status de toda cúpula (2.3), na ordem exata do contrato. É a mesma
 * lista que a migração `0013` semeia para o usuário existente e que `ensurePersonal`
 * usa para o usuário novo.
 */
export const DEFAULT_PROJECT_STATUSES: readonly {
  readonly name: string;
  readonly kind: ProjectStatusKind;
  readonly palette: (typeof PALETTES)[number];
}[] = [
  { name: 'Ideia', kind: 'not_started', palette: 'blue' },
  { name: 'Planejado', kind: 'not_started', palette: 'violet' },
  { name: 'Em andamento', kind: 'active', palette: 'amber' },
  { name: 'Pausado', kind: 'paused', palette: 'orange' },
  { name: 'Concluído', kind: 'done', palette: 'green' },
  { name: 'Cancelado', kind: 'cancelled', palette: 'red' },
];

/**
 * Status da cúpula (2.3). `position` é a ordem das colunas e o nome é único na cúpula
 * sem diferenciar maiúsculas (3.1); o tipo é fixo depois de criado, conferido no serviço.
 */
export const projectStatuses = sqliteTable(
  'project_statuses',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id')
      .notNull()
      .references(() => cupolas.id),
    name: text('name').notNull(),
    kind: text('kind', { enum: PROJECT_STATUS_KINDS }).notNull(),
    palette: text('palette', { enum: PALETTES }).notNull(),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('project_statuses_pos_idx').on(t.cupolaId, t.position).where(notDeletedSql),
    // `COLLATE NOCASE` como o contrato pede: "Em andamento" e "em andamento" colidem.
    uniqueIndex('project_statuses_name_uq')
      .on(t.cupolaId, sql`"name" collate nocase`)
      .where(notDeletedSql),
    enumCheck('project_statuses_kind_ck', 'kind', PROJECT_STATUS_KINDS),
    enumCheck('project_statuses_palette_ck', 'palette', PALETTES),
  ],
);

/**
 * Projeto (2.2): a casca que reúne tarefas, marcos e a nota ligada. `status_id` é da
 * mesma cúpula (conferido no serviço); `closed_at` é derivado do tipo do status e não
 * entra na escrita; `manual_progress` só vale quando não há tarefa contável.
 */
export const projects = sqliteTable(
  'projects',
  {
    ...baseColumns(),
    cupolaId: text('cupola_id')
      .notNull()
      .references(() => cupolas.id),
    statusId: text('status_id')
      .notNull()
      .references(() => projectStatuses.id),
    name: text('name').notNull(),
    description: text('description'),
    icon: text('icon'),
    palette: text('palette', { enum: PALETTES }).notNull(),
    priority: text('priority', { enum: PROJECT_PRIORITIES }).notNull().default('none'),
    startDay: text('start_day'),
    dueDay: text('due_day'),
    // Nota do projeto: `pages.cupola_id` igual à da cúpula; um projeto por nota.
    pageId: text('page_id').references(() => pages.id),
    remindEnabled: integer('remind_enabled', { mode: 'boolean' }).notNull().default(true),
    manualProgress: integer('manual_progress'),
    closedAt: integer('closed_at'),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('projects_cupola_idx').on(t.cupolaId, t.statusId).where(notDeletedSql),
    index('projects_due_idx')
      .on(t.cupolaId, t.dueDay)
      .where(sql`"due_day" is not null and "deleted_at" is null`),
    index('projects_closed_idx')
      .on(t.cupolaId, t.closedAt)
      .where(sql`"closed_at" is not null and "deleted_at" is null`),
    uniqueIndex('projects_page_uq')
      .on(t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    enumCheck('projects_palette_ck', 'palette', PALETTES),
    enumCheck('projects_priority_ck', 'priority', PROJECT_PRIORITIES),
    // `due_day` nunca antes do início, quando os dois existem (2.2).
    check(
      'projects_due_ck',
      sql`"start_day" is null or "due_day" is null or "due_day" >= "start_day"`,
    ),
    check(
      'projects_manual_progress_ck',
      sql`"manual_progress" is null or ("manual_progress" >= 0 and "manual_progress" <= 100)`,
    ),
    check('projects_remind_ck', sql`"remind_enabled" in (0, 1)`),
  ],
);

/** Marco do projeto (2.6): nome e data obrigatórios; não tem "concluído" próprio. */
export const projectMilestones = sqliteTable(
  'project_milestones',
  {
    ...baseColumns(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    title: text('title').notNull(),
    day: text('day').notNull(),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [index('project_milestones_day_idx').on(t.projectId, t.day, t.id).where(notDeletedSql)],
);

/**
 * Área da vida que **cada membro** associa ao projeto (2.2). `user_id` é o membro que
 * escolheu a área, não o dono dos dados do projeto; ninguém lê a área do outro.
 */
export const projectMemberAreas = sqliteTable(
  'project_member_areas',
  {
    ...baseColumns(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    lifeAreaId: text('life_area_id').references(() => lifeAreas.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    uniqueIndex('project_member_areas_uq').on(t.projectId, t.userId).where(notDeletedSql),
    index('project_member_areas_area_idx')
      .on(t.userId, t.lifeAreaId)
      .where(sql`"life_area_id" is not null and "deleted_at" is null`),
  ],
);

export type ProjectStatus = typeof projectStatuses.$inferSelect;
export type NewProjectStatus = typeof projectStatuses.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type ProjectMilestone = typeof projectMilestones.$inferSelect;
export type NewProjectMilestone = typeof projectMilestones.$inferInsert;
export type ProjectMemberArea = typeof projectMemberAreas.$inferSelect;
export type NewProjectMemberArea = typeof projectMemberAreas.$inferInsert;
