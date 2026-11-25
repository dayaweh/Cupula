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
  dreamRefSchema,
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

export const PROJECT_PRIORITIES = TASK_PRIORITIES;
export const projectPrioritySchema = taskPrioritySchema;
export type ProjectPriority = z.infer<typeof projectPrioritySchema>;

export const PROJECT_VIEWS = ['board', 'list', 'archive'] as const;
export const projectViewSchema = z.enum(PROJECT_VIEWS);
export type ProjectView = z.infer<typeof projectViewSchema>;

export const PROJECT_DUE_FILTERS = ['overdue', 'week', 'month', 'none'] as const;
export const projectDueFilterSchema = z.enum(PROJECT_DUE_FILTERS);
export type ProjectDueFilter = z.infer<typeof projectDueFilterSchema>;

export const PROJECT_PALETTES = CALENDAR_PALETTES;
export const projectPaletteSchema = calendarPaletteSchema;
export type ProjectPalette = z.infer<typeof projectPaletteSchema>;

const revisionSchema = z.int().min(1);

const projectNameSchema = singleLineText(LIMITS.projectName);

const projectDescriptionSchema = z
  .string()
  .trim()
  .max(LIMITS.projectDescription, `Use no máximo ${LIMITS.projectDescription} caracteres.`)
  .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');

const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const GRAPHEME_SEGMENTER = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

function isEmoji(value: string): boolean {
  if ([...GRAPHEME_SEGMENTER.segment(value)].length !== 1) {
    return false;
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

function isProjectIcon(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.iconName) {
    return false;
  }
  return ICON_NAME_PATTERN.test(value) || isEmoji(value);
}

const projectIconSchema = z
  .string()
  .refine(isProjectIcon, 'Ícone inválido: use um emoji ou um nome de ícone.');

const manualProgressSchema = z.int().min(0).max(100);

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
  cupolaId: idSchema.optional(),
  name: projectNameSchema,
  description: projectDescriptionSchema.nullable().optional(),
  icon: projectIconSchema.nullable().optional(),
  palette: projectPaletteSchema.optional(),
  priority: projectPrioritySchema.optional(),
  statusId: idSchema.optional(),
  startDay: daySchema.nullable().optional(),
  dueDay: daySchema.nullable().optional(),
  pageId: idSchema.nullable().optional(),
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

export const projectStatusListSchema = z.object({
  items: z.array(projectStatusSchema).max(LIMITS.projectStatuses),
});
export type ProjectStatusList = z.infer<typeof projectStatusListSchema>;

export const projectStatusListQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
});
export type ProjectStatusListQuery = z.infer<typeof projectStatusListQuerySchema>;

export const projectStatusCreateInputSchema = z.strictObject({
  cupolaId: idSchema.optional(),
  name: projectStatusNameSchema,
  kind: projectStatusKindSchema,
  palette: projectPaletteSchema,
});
export type ProjectStatusCreateInput = z.infer<typeof projectStatusCreateInputSchema>;

export const projectStatusUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: projectStatusNameSchema.optional(),
    palette: projectPaletteSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type ProjectStatusUpdateInput = z.infer<typeof projectStatusUpdateInputSchema>;

export const projectStatusOrderInputSchema = z.strictObject({
  cupolaId: idSchema.optional(),
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.projectStatuses)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem status repetidos.'),
});
export type ProjectStatusOrderInput = z.infer<typeof projectStatusOrderInputSchema>;

export const projectStatusDeleteQuerySchema = z.strictObject({
  moveTo: idSchema.optional(),
});
export type ProjectStatusDeleteQuery = z.infer<typeof projectStatusDeleteQuerySchema>;

export const projectNoteSchema = z.object({
  pageId: idSchema,
  title: z.string(),
  deletedAt: timestampSchema.nullable(),
  myRole: cupolaRoleSchema,
});
export type ProjectNote = z.infer<typeof projectNoteSchema>;

export const projectMemberAreaSchema = z.object({
  projectId: idSchema,
  userId: idSchema,
  lifeAreaId: idSchema.nullable(),
  revision: z.int(),
});
export type ProjectMemberArea = z.infer<typeof projectMemberAreaSchema>;

export const projectAreaInputSchema = z.strictObject({
  lifeAreaId: idSchema.nullable(),
});
export type ProjectAreaInput = z.infer<typeof projectAreaInputSchema>;

export const PROJECT_PROGRESS_MODES = ['tasks', 'manual', 'empty'] as const;
export const projectProgressModeSchema = z.enum(PROJECT_PROGRESS_MODES);
export type ProjectProgressMode = z.infer<typeof projectProgressModeSchema>;

export const projectProgressSchema = z.object({
  percent: z.int().min(0).max(100),
  mode: projectProgressModeSchema,
  done: z.int().min(0),
  total: z.int().min(0),
});
export type ProjectProgress = z.infer<typeof projectProgressSchema>;

export const projectMilestoneSchema = z.object({
  id: idSchema,
  projectId: idSchema,
  title: z.string(),
  day: daySchema,
  revision: z.int(),
});
export type ProjectMilestone = z.infer<typeof projectMilestoneSchema>;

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
  lifeAreaId: idSchema.nullable(),
  revision: z.int(),
});
export type ProjectCard = z.infer<typeof projectCardSchema>;
export const projectSummarySchema = projectCardSchema;
export type ProjectSummary = ProjectCard;

export const projectDetailSchema = projectCardSchema.extend({
  milestones: z.array(projectMilestoneSchema).max(LIMITS.projectMilestones),
  manualProgress: z.int().min(0).max(100).nullable(),
  closedAt: timestampSchema.nullable(),
  note: projectNoteSchema.nullable(),
  pageId: idSchema.nullable(),
  remindEnabled: z.boolean(),
  dream: dreamRefSchema.nullable().optional(),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

export const projectBoardGroupSchema = z.object({
  status: projectStatusSchema,
  projects: z.array(projectCardSchema).max(LIMITS.projectsPerCupola),
});
export type ProjectBoardGroup = z.infer<typeof projectBoardGroupSchema>;

export const projectBoardSchema = z.object({
  cupola: cupolaSummarySchema,
  statuses: z.array(projectBoardGroupSchema).max(LIMITS.projectStatuses),
  archiveCount: z.int().min(0),
});
export type ProjectBoard = z.infer<typeof projectBoardSchema>;

export const projectListSchema = z.object({
  items: z.array(projectCardSchema).max(LIMITS.projects),
});
export type ProjectList = z.infer<typeof projectListSchema>;

export const projectListQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
  view: projectViewSchema.default('board'),
  statusKind: projectStatusKindSchema.optional(),
  areaId: idSchema.optional(),
  due: projectDueFilterSchema.optional(),
  q: z.string().trim().max(LIMITS.searchQuery).optional(),
});
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>;

export const projectTaskItemSchema = taskSummarySchema.extend({
  projectName: z.string().nullable(),
  projectPalette: projectPaletteSchema.nullable(),
});
export type ProjectTaskItem = z.infer<typeof projectTaskItemSchema>;

export const projectTaskPageSchema = pageSchema(projectTaskItemSchema);
export type ProjectTaskPage = z.infer<typeof projectTaskPageSchema>;

export const projectTasksQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
  projectId: idSchema.optional(),
  statusKind: projectStatusKindSchema.optional(),
  areaId: idSchema.optional(),
  due: projectDueFilterSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type ProjectTasksQuery = z.infer<typeof projectTasksQuerySchema>;

export const projectTaskGroupSchema = z.object({
  milestone: projectMilestoneSchema.nullable(),
  tasks: z.array(taskSummarySchema).max(LIMITS.projectTasks),
});
export type ProjectTaskGroup = z.infer<typeof projectTaskGroupSchema>;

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

export const projectAgendaQuerySchema = projectAgendaQuery(timestampSchema);
export type ProjectAgendaQuery = z.infer<typeof projectAgendaQuerySchema>;

export const projectAgendaQueryInputSchema = projectAgendaQuery(timestampQuerySchema);
export type ProjectAgendaQueryInput = z.infer<typeof projectAgendaQueryInputSchema>;

export const projectAgendaSchema = z.object({
  items: z.array(agendaOccurrenceSchema).max(AGENDA_LIMITS.items),
});
export type ProjectAgenda = z.infer<typeof projectAgendaSchema>;

export const PROJECT_OVERVIEW_ACTIVE = 3;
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

export const projectOverviewSchema = z.object({
  active: z.array(projectCardSchema).max(PROJECT_OVERVIEW_ACTIVE),
  upcoming: z.array(projectOverviewEntrySchema).max(LIMITS.projectMilestones + LIMITS.projects),
});
export type ProjectOverview = z.infer<typeof projectOverviewSchema>;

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
