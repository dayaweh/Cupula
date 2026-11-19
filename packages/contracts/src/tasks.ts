import { z } from 'zod';
import {
  blockIdSchema,
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';
import { rruleInputSchema } from './events.ts';

/**
 * Tarefas (contrato da fase 2, seções 2.4, 3.1, 4.4 e 5.3).
 *
 * Tarefa é modelo próprio, com recorrência **rolante**: concluir grava histórico e
 * recalcula a próxima ocorrência, sem instâncias materializadas. No máximo um entre
 * `dueAt` e `dueDate` é preenchido — invariante do serviço, conferida também aqui.
 */

export const TASK_PRIORITIES = ['none', 'low', 'medium', 'high'] as const;
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const TASK_STATUSES = ['open', 'done', 'cancelled'] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const TASK_VIEWS = ['today', 'upcoming', 'overdue', 'no_date', 'all'] as const;
export const taskViewSchema = z.enum(TASK_VIEWS);
export type TaskView = z.infer<typeof taskViewSchema>;

/** Teto de cada bloco de `GET /tasks/today` (5.3). */
const TODAY_LIMIT = 50;

const revisionSchema = z.int().min(1);
const notesSchema = z
  .string()
  .max(LIMITS.taskNotes)
  .refine(
    (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    'Caracteres de controle não são aceitos.',
  );
const estimateMinutesSchema = z
  .int()
  .min(LIMITS.taskEstimateMinutesMin)
  .max(LIMITS.taskEstimateMinutesMax);
/**
 * Deslocamento do lembrete da tarefa, em minutos antes do prazo (2.11). O teto é o mesmo
 * dos lembretes de evento (6.4): nulo = sem aviso.
 */
const reminderOffsetSchema = z.int().min(0).max(LIMITS.eventReminderMinutes);

function dueIssues(value: {
  dueAt?: number | null | undefined;
  dueDate?: string | null | undefined;
}): string[] {
  if (
    value.dueAt !== undefined &&
    value.dueAt !== null &&
    value.dueDate !== undefined &&
    value.dueDate !== null
  ) {
    return ['Informe dueAt ou dueDate, não os dois.'];
  }
  return [];
}

/**
 * Regras de projeto da tarefa (fase 6, 2.4 e 2.6): subtarefa não entra em projeto, e marco
 * só existe com projeto. Na edição parcial a coerência com o que já está gravado fica com o
 * serviço; aqui só se recusa o que o próprio corpo já contradiz.
 */
function projectIssues(
  value: {
    parentId?: string | null | undefined;
    projectId?: string | null | undefined;
    milestoneId?: string | null | undefined;
  },
  creating: boolean,
): string[] {
  const issues: string[] = [];
  const inProject =
    (value.projectId !== undefined && value.projectId !== null) ||
    (value.milestoneId !== undefined && value.milestoneId !== null);
  if (typeof value.parentId === 'string' && inProject) {
    issues.push('Subtarefa não entra em projeto.');
  }
  const milestone = value.milestoneId !== undefined && value.milestoneId !== null;
  const hasProject = value.projectId !== undefined && value.projectId !== null;
  if (milestone && !hasProject && (creating || value.projectId === null)) {
    issues.push('Marco só existe com projeto.');
  }
  return issues;
}

/** Tarefa como as listas devolvem. */
export const taskSummarySchema = z.object({
  id: idSchema,
  title: z.string(),
  dueAt: timestampSchema.nullable(),
  dueDate: daySchema.nullable(),
  priority: taskPrioritySchema,
  status: taskStatusSchema,
  completedAt: timestampSchema.nullable(),
  rrule: z.string().nullable(),
  estimateMinutes: z.int().nullable(),
  parentId: idSchema.nullable(),
  position: z.int(),
  pageId: idSchema.nullable(),
  lifeAreaId: idSchema.nullable(),
  /** Projeto da tarefa (fase 6); nulo em tarefa avulsa. */
  projectId: idSchema.nullable(),
  /**
   * Marco do projeto (fase 6, 2.6); opcional para a resposta da fase 2 continuar válida.
   * Só existe junto de `projectId`.
   */
  milestoneId: idSchema.nullable().optional(),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type TaskSummary = z.infer<typeof taskSummarySchema>;

/** `GET /tasks/:id`: a tarefa com notas, tags e subtarefas (profundidade 2). */
export const taskDetailSchema = taskSummarySchema.extend({
  notes: z.string().nullable(),
  /**
   * Minutos antes do prazo em que o lembrete avisa; nulo = sem lembrete (2.11). Vive no
   * detalhe, e não no resumo: as listas não usam o offset, e o painel da nota monta os
   * resumos sem passar por aqui.
   */
  reminderOffsetMinutes: reminderOffsetSchema.nullable(),
  tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity),
  subtasks: z.array(taskSummarySchema).max(LIMITS.subtasksPerTask),
});
export type TaskDetail = z.infer<typeof taskDetailSchema>;

export const taskListSchema = pageSchema(taskSummarySchema);
export type TaskList = z.infer<typeof taskListSchema>;

/** `GET /tasks/today`: os dois blocos da tela, cada um com teto de 50. */
export const taskTodaySchema = z.object({
  today: z.array(taskSummarySchema).max(TODAY_LIMIT),
  overdue: z.array(taskSummarySchema).max(TODAY_LIMIT),
});
export type TaskToday = z.infer<typeof taskTodaySchema>;

/** `POST /tasks/:id/complete`: `next` é a próxima ocorrência de uma tarefa rolante. */
export const taskCompleteResultSchema = z.object({
  task: taskDetailSchema,
  next: taskSummarySchema.nullable(),
});
export type TaskCompleteResult = z.infer<typeof taskCompleteResultSchema>;

export const taskCreateInputSchema = z
  .strictObject({
    title: singleLineText(LIMITS.taskTitle),
    notes: notesSchema.nullable().optional(),
    dueAt: timestampSchema.nullable().optional(),
    dueDate: daySchema.nullable().optional(),
    priority: taskPrioritySchema.optional(),
    rrule: rruleInputSchema.nullable().optional(),
    reminderOffsetMinutes: reminderOffsetSchema.nullable().optional(),
    estimateMinutes: estimateMinutesSchema.nullable().optional(),
    parentId: idSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    /** Projeto e marco da fase 6 (2.4 e 2.6). */
    projectId: idSchema.nullable().optional(),
    milestoneId: idSchema.nullable().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
  })
  .superRefine((value, ctx) => {
    for (const message of dueIssues(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
    for (const message of projectIssues(value, true)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type TaskCreateInput = z.infer<typeof taskCreateInputSchema>;

export const taskUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: singleLineText(LIMITS.taskTitle).optional(),
    notes: notesSchema.nullable().optional(),
    dueAt: timestampSchema.nullable().optional(),
    dueDate: daySchema.nullable().optional(),
    priority: taskPrioritySchema.optional(),
    status: taskStatusSchema.optional(),
    rrule: rruleInputSchema.nullable().optional(),
    reminderOffsetMinutes: reminderOffsetSchema.nullable().optional(),
    estimateMinutes: estimateMinutesSchema.nullable().optional(),
    parentId: idSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    projectId: idSchema.nullable().optional(),
    milestoneId: idSchema.nullable().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields.baseRevision;
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    for (const message of dueIssues(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
    for (const message of projectIssues(value, false)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type TaskUpdateInput = z.infer<typeof taskUpdateInputSchema>;

export const taskCompleteInputSchema = z.strictObject({
  baseRevision: revisionSchema,
});
export type TaskCompleteInput = z.infer<typeof taskCompleteInputSchema>;

/** `POST /tasks/:id/move`: põe a tarefa antes de `beforeId`; `null` vai para o fim. */
export const taskMoveInputSchema = z.strictObject({
  beforeId: idSchema.nullable(),
  baseRevision: revisionSchema,
  /** Troca de marco junto com a posição, numa escrita só (fase 6, 2.6). */
  milestoneId: idSchema.nullable().optional(),
});
export type TaskMoveInput = z.infer<typeof taskMoveInputSchema>;

/**
 * `POST /tasks/:id/time-blocks` (fase 6, 2.7 e 5.4): bloco de tempo local ligado à tarefa.
 * A duração é de 5 a 480 minutos e o fim vem depois do início; o mesmo dia **local** é
 * conferido no serviço, que é quem conhece o fuso do usuário. `taskId` não entra: o vínculo
 * só nasce nesta rota, nunca no `POST /events` genérico.
 */
export const taskTimeBlockInputSchema = z
  .strictObject({
    startAt: timestampSchema,
    endAt: timestampSchema,
    /** Calendário de destino; precisa ser local (6.4). */
    calendarId: idSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const minutes = (value.endAt - value.startAt) / 60_000;
    if (value.endAt <= value.startAt) {
      ctx.addIssue({ code: 'custom', message: 'O fim do bloco precisa ser depois do início.' });
      return;
    }
    if (minutes < LIMITS.projectBlockMinutesMin || minutes > LIMITS.projectBlockMinutesMax) {
      ctx.addIssue({
        code: 'custom',
        message: `O bloco precisa durar de ${String(LIMITS.projectBlockMinutesMin)} a ${String(LIMITS.projectBlockMinutesMax)} minutos.`,
      });
    }
  });
export type TaskTimeBlockInput = z.infer<typeof taskTimeBlockInputSchema>;

/** `PUT /tasks/:id/page`: liga ou desliga a nota da tarefa (2.13). */
export const taskLinkPageInputSchema = z.strictObject({
  pageId: idSchema.nullable(),
});
export type TaskLinkPageInput = z.infer<typeof taskLinkPageInputSchema>;

/** `POST /tasks/from-checklist`: item de checklist da nota vira tarefa ligada a ela. */
export const taskFromChecklistInputSchema = z.strictObject({
  pageId: idSchema,
  blockId: blockIdSchema,
  text: singleLineText(LIMITS.taskTitle),
});
export type TaskFromChecklistInput = z.infer<typeof taskFromChecklistInputSchema>;

/** `GET /tasks`: view, filtros e cursor (5.3). */
export const taskListQuerySchema = z.strictObject({
  view: taskViewSchema.default('all'),
  date: daySchema.optional(),
  tagId: idSchema.optional(),
  pageId: idSchema.optional(),
  parentId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

export const taskDeleteResultSchema = z.object({ ok: z.literal(true) });
export type TaskDeleteResult = z.infer<typeof taskDeleteResultSchema>;
