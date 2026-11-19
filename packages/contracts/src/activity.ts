import { z } from 'zod';
import {
  cursorSchema,
  entityTypeSchema,
  idSchema,
  pageLimitSchema,
  pageSchema,
  timestampSchema,
} from './common.ts';

export const ACTOR_TYPES = ['user', 'agent', 'mcp', 'system', 'sync'] as const;
export const ACTIVITY_ACTIONS = ['create', 'update', 'delete', 'restore', 'custom'] as const;
/**
 * Tipos de entidade que o log grava. `entityType` continua texto livre no contrato (fases
 * futuras acrescentam tipos), mas o front usa esta lista para garantir que todo tipo conhecido
 * tem rótulo traduzido. Cobre as fases 0 a 5: a fase 4 estreou hábito, meta, Roda e
 * `life_area_delete`, a fase 2/3 já gravava evento, tarefa, rotina e calendário, e a fase 5
 * acrescenta as entidades de finanças.
 */
export const ACTIVITY_ENTITY_TYPES = [
  'tag',
  'tagging',
  'life_area',
  'life_area_order',
  'life_area_delete',
  'reminder',
  'link',
  'file',
  'notification',
  'session',
  'settings',
  'backup',
  'export',
  'vault',
  'page',
  'page_move',
  'page_trash',
  'note_template',
  'event',
  'event_series',
  'event_occurrence',
  'event_delete',
  'task',
  'task_move',
  'task_delete',
  'routine',
  'calendar',
  'calendar_order',
  'calendar_account',
  'calendar_account_calendar',
  'calendar_mirror_series',
  'habit',
  'habit_log',
  'habit_order',
  'goal',
  'goal_checkin',
  'goal_milestone',
  'goal_order',
  // Conversão de meta alimentada por hábito para manual: retrato próprio (FIX-G, 4.3).
  'goal_convert',
  'life_wheel_month',
  'life_wheel_score',
  // Finanças (fase 5, seção 3.4): conta, categoria, lançamento, recorrência, orçamento e
  // lote importado entram na atividade e no desfazer. Os serviços gravam também tipos com
  // sufixo (`finance_transaction_edit`, `finance_import_batch_edit`, `finance_category_delete`,
  // `finance_account_order`, `finance_category_order`); eles estão aqui para a tela de
  // Atividades nunca mostrar o identificador cru (REV-5-15).
  'finance_account',
  'finance_account_order',
  'finance_category',
  'finance_category_delete',
  'finance_category_order',
  'finance_transaction',
  'finance_transaction_edit',
  'finance_recurrence',
  'finance_budget',
  'finance_import_batch',
  'finance_import_batch_edit',
  // Projetos e cúpulas (fase 6, seção 3.4): entidade, marcos, áreas por membro e os tipos
  // próprios de atividade que acompanham desfazer (apagar, reordenar, nota e área).
  'cupola',
  'cupola_member',
  'project',
  'project_status',
  'project_milestone',
  'project_member_area',
  'project_delete',
  'project_status_delete',
  'project_milestone_delete',
  'project_status_order',
  'project_note',
  'project_area',
  'cupola_delete',
  'cupola_member_remove',
] as const;
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];

export function isActivityEntityType(value: string): value is ActivityEntityType {
  return (ACTIVITY_ENTITY_TYPES as readonly string[]).includes(value);
}

export const actorTypeSchema = z.enum(ACTOR_TYPES);
export const activityActionSchema = z.enum(ACTIVITY_ACTIONS);

export const activityListQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
  entityType: entityTypeSchema.optional(),
  entityId: idSchema.optional(),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

const snapshotSchema = z.record(z.string(), z.unknown()).nullable();

export const activityEntrySchema = z.object({
  id: idSchema,
  actorType: actorTypeSchema,
  actorId: z.string().nullable(),
  action: activityActionSchema,
  entityType: z.string(),
  entityId: z.string(),
  summary: z.string(),
  before: snapshotSchema,
  after: snapshotSchema,
  requestId: z.string().nullable(),
  undoneAt: timestampSchema.nullable(),
  undoOfId: idSchema.nullable(),
  /** Se `POST /activity/:id/undo` pode ser chamado para esta entrada. */
  undoable: z.boolean(),
  createdAt: timestampSchema,
});
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const activityPageSchema = pageSchema(activityEntrySchema);
export type ActivityPage = z.infer<typeof activityPageSchema>;
