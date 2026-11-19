import { z } from 'zod';
import {
  AGENDA_LIMITS,
  agendaOccurrenceSchema,
  agendaRangeBounds,
  agendaRangeErrorMessage,
} from './agenda.ts';
import { CALENDAR_PALETTES, calendarPaletteSchema } from './calendar.ts';
import {
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampQuerySchema,
  timestampSchema,
} from './common.ts';
import { cupolaRoleSchema, cupolaSummarySchema } from './cupolas.ts';
import { TASK_PRIORITIES, taskPrioritySchema, taskSummarySchema } from './tasks.ts';

/**
 * Projetos (contrato da fase 6, seções 2.2 a 2.6 e 5.3).
 *
 * A prioridade é a mesma lista e o mesmo sentido da tarefa; a paleta é a do design system,
 * nunca `#RRGGBB`. Progresso, contadores, atraso, `closedAt` e o objeto de status são
 * **saída**: nenhum deles entra pela escrita (5.7).
 */

/** Prioridade do projeto: a mesma lista da tarefa (2.2). */
export const PROJECT_PRIORITIES = TASK_PRIORITIES;
export const projectPrioritySchema = taskPrioritySchema;
export type ProjectPriority = z.infer<typeof projectPrioritySchema>;

/** Visão da tela de projetos (5.3): quadro, lista e arquivo. */
export const PROJECT_VIEWS = ['board', 'list', 'archive'] as const;
export const projectViewSchema = z.enum(PROJECT_VIEWS);
export type ProjectView = z.infer<typeof projectViewSchema>;

/**
 * Filtro de prazo da lista (7.3): atrasado, próximos 7 dias, próximos 30 dias ou sem prazo.
 * O serviço calcula o corte no fuso do usuário; o schema só fecha a lista.
 */
export const PROJECT_DUE_FILTERS = ['overdue', 'week', 'month', 'none'] as const;
export const projectDueFilterSchema = z.enum(PROJECT_DUE_FILTERS);
export type ProjectDueFilter = z.infer<typeof projectDueFilterSchema>;

/** Paleta do projeto: a lista fechada de oito do design system (2.2). */
export const PROJECT_PALETTES = CALENDAR_PALETTES;
export const projectPaletteSchema = calendarPaletteSchema;
export type ProjectPalette = z.infer<typeof projectPaletteSchema>;

const revisionSchema = z.int().min(1);

const projectNameSchema = singleLineText(LIMITS.projectName);

/** Descrição curta em texto puro, sem HTML (2.2); quebras de linha não são aceitas. */
const projectDescriptionSchema = z
  .string()
  .trim()
  .max(LIMITS.projectDescription, `Use no máximo ${LIMITS.projectDescription} caracteres.`)
  .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');

/** Nome de ícone do design system: minúsculas, dígitos e hífen. */
const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const GRAPHEME_SEGMENTER = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

/** Emoji é um grafema pictográfico; qualquer coisa com vários grafemas não é ícone. */
function isEmoji(value: string): boolean {
  if ([...GRAPHEME_SEGMENTER.segment(value)].length !== 1) {
    return false;
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

/** Ícone do projeto: a mesma regra do hábito (2.2 e 6.1), nunca URL nem marcação. */
function isProjectIcon(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.iconName) {
    return false;
  }
  return ICON_NAME_PATTERN.test(value) || isEmoji(value);
}

const projectIconSchema = z
  .string()
  .refine(isProjectIcon, 'Ícone inválido: use um emoji ou um nome de ícone.');

/** `manual_progress`: inteiro de 0 a 100 (2.5). */
const manualProgressSchema = z.int().min(0).max(100);

/** Datas do projeto: `start_day ≤ due_day` quando as duas existem (2.2). */
function dayIssues(value: {
  readonly startDay?: string | null | undefined;
  readonly dueDay?: string | null | undefined;
}): string[] {
  if (typeof value.startDay === 'string' && typeof value.dueDay === 'string') {
    if (value.dueDay < value.startDay) {
      return ['O prazo precisa ser no mesmo dia do início ou depois.'];
    }
  }
  return [];
}

const createFields = {
  /** Ausente vale a cúpula pessoal (5.3). */
  cupolaId: idSchema.optional(),
  name: projectNameSchema,
  description: projectDescriptionSchema.nullable().optional(),
  icon: projectIconSchema.nullable().optional(),
  palette: projectPaletteSchema.optional(),
  priority: projectPrioritySchema.optional(),
  /** Ausente cai no primeiro status `not_started` por posição (2.3). */
  statusId: idSchema.optional(),
  startDay: daySchema.nullable().optional(),
  dueDay: daySchema.nullable().optional(),
  /** Nota ligada; a página precisa ser pessoal, sem subpáginas e da mesma cúpula (2.2). */
  pageId: idSchema.nullable().optional(),
  /**
   * Área da vida do criador (4.4 e 5.3): grava a linha de `project_member_areas` dele.
   * A área de cada membro muda depois por `PUT /projects/:id/area`, nunca pela edição.
   */
  lifeAreaId: idSchema.nullable().optional(),
  remindEnabled: z.boolean().optional(),
  manualProgress: manualProgressSchema.nullable().optional(),
} as const;

export const projectCreateInputSchema = z.strictObject(createFields).superRefine((value, ctx) => {
  for (const message of dayIssues(value)) {
    ctx.addIssue({ code: 'custom', message });
  }
});
export type ProjectCreateInput = z.infer<typeof projectCreateInputSchema>;

const updateFields = {
  name: projectNameSchema.optional(),
  description: projectDescriptionSchema.nullable().optional(),
  icon: projectIconSchema.nullable().optional(),
  palette: projectPaletteSchema.optional(),
  priority: projectPrioritySchema.optional(),
  statusId: idSchema.optional(),
  startDay: daySchema.nullable().optional(),
  dueDay: daySchema.nullable().optional(),
  /** `null` desvincula a nota (4.4). */
  pageId: idSchema.nullable().optional(),
  remindEnabled: z.boolean().optional(),
  manualProgress: manualProgressSchema.nullable().optional(),
} as const;

export const projectUpdateInputSchema = z
  .strictObject({ baseRevision: revisionSchema, ...updateFields })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields['baseRevision'];
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    for (const message of dayIssues(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
export type ProjectUpdateInput = z.infer<typeof projectUpdateInputSchema>;

// ---------------------------------------------------------------------------------------
// Status por cúpula (2.3)
// ---------------------------------------------------------------------------------------

/** Tipo fixo de status: a leitura pergunta ao tipo, nunca ao nome (2.3). */
export const PROJECT_STATUS_KINDS = [
  'not_started',
  'active',
  'paused',
  'done',
  'cancelled',
] as const;
export const projectStatusKindSchema = z.enum(PROJECT_STATUS_KINDS);
export type ProjectStatusKind = z.infer<typeof projectStatusKindSchema>;

const projectStatusNameSchema = singleLineText(LIMITS.projectStatusName);

/** Status como a API devolve (5.3). */
export const projectStatusSchema = z.object({
  id: idSchema,
  cupolaId: idSchema,
  name: z.string(),
  kind: projectStatusKindSchema,
  palette: projectPaletteSchema,
  position: z.int(),
  revision: z.int(),
});
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/** `GET /projects/statuses?cupolaId=`: lista curta, na ordem de `position`. */
export const projectStatusListSchema = z.object({
  items: z.array(projectStatusSchema).max(LIMITS.projectStatuses),
});
export type ProjectStatusList = z.infer<typeof projectStatusListSchema>;

export const projectStatusListQuerySchema = z.strictObject({
  /** Ausente vale a cúpula pessoal (5.3). */
  cupolaId: idSchema.optional(),
});
export type ProjectStatusListQuery = z.infer<typeof projectStatusListQuerySchema>;

/** `POST /projects/statuses`: nome, tipo e paleta; a posição é o fim da lista. */
export const projectStatusCreateInputSchema = z.strictObject({
  cupolaId: idSchema.optional(),
  name: projectStatusNameSchema,
  kind: projectStatusKindSchema,
  palette: projectPaletteSchema,
});
export type ProjectStatusCreateInput = z.infer<typeof projectStatusCreateInputSchema>;

/** `PATCH /projects/statuses/:id`: nome e paleta; o tipo nunca muda (2.3). */
export const projectStatusUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: projectStatusNameSchema.optional(),
    palette: projectPaletteSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type ProjectStatusUpdateInput = z.infer<typeof projectStatusUpdateInputSchema>;

/** `PUT /projects/statuses/order`: a nova ordem inteira, numa escrita só (REV-0-06). */
export const projectStatusOrderInputSchema = z.strictObject({
  cupolaId: idSchema.optional(),
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.projectStatuses)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem status repetidos.'),
});
export type ProjectStatusOrderInput = z.infer<typeof projectStatusOrderInputSchema>;

/** `DELETE /projects/statuses/:id?moveTo=`: destino obrigatório quando há projeto (2.3). */
export const projectStatusDeleteQuerySchema = z.strictObject({
  moveTo: idSchema.optional(),
});
export type ProjectStatusDeleteQuery = z.infer<typeof projectStatusDeleteQuerySchema>;

// ---------------------------------------------------------------------------------------
// Nota e área do projeto (2.2)
// ---------------------------------------------------------------------------------------

/**
 * Nota ligada ao projeto, como o detalhe devolve: a página compartilhada com a cúpula.
 * `deletedAt` preenchido significa "nota na lixeira"; `myRole` é o papel de quem pediu.
 */
export const projectNoteSchema = z.object({
  pageId: idSchema,
  title: z.string(),
  deletedAt: timestampSchema.nullable(),
  myRole: cupolaRoleSchema,
});
export type ProjectNote = z.infer<typeof projectNoteSchema>;

/**
 * Linha de `project_member_areas`: a área que **cada membro** associa ao projeto. `userId`
 * é o membro, não o dono dos dados do projeto; ninguém lê a linha do outro (2.2).
 */
export const projectMemberAreaSchema = z.object({
  projectId: idSchema,
  userId: idSchema,
  lifeAreaId: idSchema.nullable(),
  revision: z.int(),
});
export type ProjectMemberArea = z.infer<typeof projectMemberAreaSchema>;

/** `PUT /projects/:id/area`: a área do **próprio** membro, qualquer papel (4.4). */
export const projectAreaInputSchema = z.strictObject({
  lifeAreaId: idSchema.nullable(),
});
export type ProjectAreaInput = z.infer<typeof projectAreaInputSchema>;

// ---------------------------------------------------------------------------------------
// Saída do projeto (5.3)
// ---------------------------------------------------------------------------------------

/** Como o percentual foi obtido (2.5): pelas tarefas, manual ou vazio. */
export const PROJECT_PROGRESS_MODES = ['tasks', 'manual', 'empty'] as const;
export const projectProgressModeSchema = z.enum(PROJECT_PROGRESS_MODES);
export type ProjectProgressMode = z.infer<typeof projectProgressModeSchema>;

/** `progress` do projeto: o módulo puro calcula, a tela só mostra (2.5). */
export const projectProgressSchema = z.object({
  percent: z.int().min(0).max(100),
  mode: projectProgressModeSchema,
  done: z.int().min(0),
  total: z.int().min(0),
});
export type ProjectProgress = z.infer<typeof projectProgressSchema>;

/** Marco do projeto: nome e data obrigatórios, sem estado próprio (2.6). */
export const projectMilestoneSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  title: z.string(),
  day: daySchema,
  revision: z.int(),
});
export type ProjectMilestone = z.infer<typeof projectMilestoneSchema>;

/**
 * Card/resumo do projeto (5.3): o que o quadro, a lista, o arquivo e a Início leem. `status`
 * é o objeto inteiro; a área é a do requester, nula quando ele não associou.
 */
export const projectCardSchema = z.object({
  id: idSchema,
  cupolaId: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  palette: projectPaletteSchema,
  priority: projectPrioritySchema,
  status: projectStatusSchema,
  startDay: daySchema.nullable(),
  dueDay: daySchema.nullable(),
  isOverdue: z.boolean(),
  progress: projectProgressSchema,
  tasksOpen: z.int().min(0),
  tasksDone: z.int().min(0),
  tasksCancelled: z.int().min(0),
  tasksRecurring: z.int().min(0),
  milestoneCount: z.int().min(0),
  /** A área da vida do requester; nula se ele não associou o projeto (2.2). */
  lifeAreaId: idSchema.nullable(),
  revision: z.int(),
});
export type ProjectCard = z.infer<typeof projectCardSchema>;
/** O contrato usa os dois nomes para a mesma forma. */
export const projectSummarySchema = projectCardSchema;
export type ProjectSummary = ProjectCard;

/** `GET /projects/:id`: card + marcos, manual, fechamento, nota e avisos (5.3). */
export const projectDetailSchema = projectCardSchema.extend({
  milestones: z.array(projectMilestoneSchema).max(LIMITS.projectMilestones),
  manualProgress: z.int().min(0).max(100).nullable(),
  /** Derivado do tipo do status; nulo enquanto o projeto está aberto (2.3). */
  closedAt: timestampSchema.nullable(),
  note: projectNoteSchema.nullable(),
  /** Só no detalhe: a nota ligada e o sino do prazo/marcos (2.2). */
  pageId: idSchema.nullable(),
  remindEnabled: z.boolean(),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

/** Um grupo do quadro: o status e os cards na ordem do serviço (2.3). */
export const projectBoardGroupSchema = z.object({
  status: projectStatusSchema,
  projects: z.array(projectCardSchema).max(LIMITS.projectsPerCupola),
});
export type ProjectBoardGroup = z.infer<typeof projectBoardGroupSchema>;

/** `GET /projects?view=board`: colunas sem `cancelled` e a contagem do arquivo. */
export const projectBoardSchema = z.object({
  cupola: cupolaSummarySchema,
  statuses: z.array(projectBoardGroupSchema).max(LIMITS.projectStatuses),
  archiveCount: z.int().min(0),
});
export type ProjectBoard = z.infer<typeof projectBoardSchema>;

/** `GET /projects?view=list|archive`: a mesma informação achatada. */
export const projectListSchema = z.object({
  items: z.array(projectCardSchema).max(LIMITS.projects),
});
export type ProjectList = z.infer<typeof projectListSchema>;

/** Filtros do quadro, da lista e do arquivo (5.3). `cupolaId` ausente = pessoal. */
export const projectListQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
  view: projectViewSchema.default('board'),
  /** Filtro pelo tipo do status, nunca pelo nome que a pessoa deu (2.3). */
  statusKind: projectStatusKindSchema.optional(),
  /** A área do requester. */
  areaId: idSchema.optional(),
  due: projectDueFilterSchema.optional(),
  q: z.string().trim().max(LIMITS.searchQuery).optional(),
});
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>;

/** Item da visão "Tarefas": a tarefa e o projeto do grupo; nulos em "Avulsas" (5.3). */
export const projectTaskItemSchema = taskSummarySchema.extend({
  projectName: z.string().nullable(),
  projectPalette: projectPaletteSchema.nullable(),
});
export type ProjectTaskItem = z.infer<typeof projectTaskItemSchema>;

/** `GET /projects/tasks`: página por cursor, Avulsas no fim (5.3). */
export const projectTaskPageSchema = pageSchema(projectTaskItemSchema);
export type ProjectTaskPage = z.infer<typeof projectTaskPageSchema>;

export const projectTasksQuerySchema = z.strictObject({
  /** Ausente vale todas as cúpulas acessíveis (5.3). */
  cupolaId: idSchema.optional(),
  projectId: idSchema.optional(),
  statusKind: projectStatusKindSchema.optional(),
  areaId: idSchema.optional(),
  due: projectDueFilterSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type ProjectTasksQuery = z.infer<typeof projectTasksQuerySchema>;

/** Grupo da lista do projeto: marco ou "Sem marco" (2.6). */
export const projectTaskGroupSchema = z.object({
  milestone: projectMilestoneSchema.nullable(),
  tasks: z.array(taskSummarySchema).max(LIMITS.projectTasks),
});
export type ProjectTaskGroup = z.infer<typeof projectTaskGroupSchema>;

/** `GET /projects/:id/tasks`: marcos por data e "Sem marco" no fim (2.6). */
export const projectTasksSchema = z.object({
  groups: z.array(projectTaskGroupSchema).max(LIMITS.projectMilestones + 1),
});
export type ProjectTasks = z.infer<typeof projectTasksSchema>;

function projectAgendaQuery(withTimestamp: z.ZodType<number>) {
  return z.strictObject({ from: withTimestamp, to: withTimestamp }).superRefine((value, ctx) => {
    const bounds = agendaRangeBounds(value.from, value.to);
    if (!bounds.ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: agendaRangeErrorMessage(bounds.reason),
      });
    }
  });
}

/** `GET /projects/:id/agenda?from=&to=`: a mesma janela de 62 dias do feed (2.7). */
export const projectAgendaQuerySchema = projectAgendaQuery(timestampSchema);
export type ProjectAgendaQuery = z.infer<typeof projectAgendaQuerySchema>;

export const projectAgendaQueryInputSchema = projectAgendaQuery(timestampQuerySchema);
export type ProjectAgendaQueryInput = z.infer<typeof projectAgendaQueryInputSchema>;

/** Marcadores, tarefas e blocos do projeto, no contrato fechado do feed (2.7). */
export const projectAgendaSchema = z.object({
  items: z.array(agendaOccurrenceSchema).max(AGENDA_LIMITS.items),
});
export type ProjectAgenda = z.infer<typeof projectAgendaSchema>;

/** Até três projetos ativos no cartão da Início (7.9). */
export const PROJECT_OVERVIEW_ACTIVE = 3;
/** Janela dos próximos prazos e marcos, em dias (4.4). */
export const PROJECT_OVERVIEW_DAYS = 30;

export const projectOverviewEntrySchema = z.object({
  projectId: idSchema,
  projectName: z.string(),
  palette: projectPaletteSchema,
  kind: z.enum(['deadline', 'milestone']),
  title: z.string(),
  day: daySchema,
  milestoneId: idSchema.nullable(),
});
export type ProjectOverviewEntry = z.infer<typeof projectOverviewEntrySchema>;

/** `GET /projects/overview`: o cartão da Início (5.3 e 7.9). */
export const projectOverviewSchema = z.object({
  active: z.array(projectCardSchema).max(PROJECT_OVERVIEW_ACTIVE),
  upcoming: z.array(projectOverviewEntrySchema).max(LIMITS.projectMilestones + LIMITS.projects),
});
export type ProjectOverview = z.infer<typeof projectOverviewSchema>;

// ---------------------------------------------------------------------------------------
// Marcos e exclusão (5.3)
// ---------------------------------------------------------------------------------------

const milestoneTitleSchema = singleLineText(LIMITS.projectName);

export const projectMilestoneCreateInputSchema = z.strictObject({
  title: milestoneTitleSchema,
  day: daySchema,
});
export type ProjectMilestoneCreateInput = z.infer<typeof projectMilestoneCreateInputSchema>;

export const projectMilestoneUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: milestoneTitleSchema.optional(),
    day: daySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type ProjectMilestoneUpdateInput = z.infer<typeof projectMilestoneUpdateInputSchema>;

export const projectDeleteResultSchema = z.object({ ok: z.literal(true) });
export type ProjectDeleteResult = z.infer<typeof projectDeleteResultSchema>;
