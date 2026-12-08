import { z } from 'zod';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  daySchema,
  eventCreateInputSchema,
  eventUpdateInputSchema,
  idSchema,
  MCP_LIMITS,
  rruleInputSchema,
  taskPrioritySchema,
  taskStatusSchema,
  timestampSchema,
} from '@cupula/contracts';
import type {
  CalendarSummary,
  EditorBlock,
  EditorDoc,
  EventDetail,
  EventScope,
} from '@cupula/contracts';
import { formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { userTimeZone } from '../services/settings.ts';
import { weekStartOf } from '../today/week.ts';
import { habitLogs, newId, pages } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import { markdownToDoc } from './render.ts';
import {
  defineTool,
  MCP_TOOL_INTERNAL_MESSAGE,
  MCP_TOOL_INTERNAL_RPC,
  MCP_TOOL_INVALID_MESSAGE,
  McpToolError,
} from './tools-base.ts';
import type { McpTool, McpToolDeps, McpToolOutput } from './tools-base.ts';

interface ItemState {
  readonly updatedAt: number;
  readonly title: string;
  readonly subtaskCount?: number;
}

type NoteArgs = { readonly id: string; readonly texto: string };
type NoteCreateArgs = {
  readonly titulo: string;
  readonly pastaId?: string | undefined;
  readonly texto: string;
};
type NoteRenameArgs = { readonly id: string; readonly titulo: string };
type TaskArgs = {
  readonly titulo: string;
  readonly projetoId?: string | undefined;
  readonly prazo?: string | undefined;
  readonly prioridade?: z.output<typeof taskPrioritySchema> | undefined;
  readonly foco?: boolean | undefined;
};
type TaskEditArgs = {
  readonly id: string;
  readonly titulo?: string | undefined;
  readonly projetoId?: string | undefined;
  readonly prazo?: string | undefined;
  readonly prioridade?: z.output<typeof taskPrioritySchema> | undefined;
  readonly status?: z.output<typeof taskStatusSchema> | undefined;
  readonly foco?: boolean | undefined;
};
type TaskIdArgs = { readonly id: string };
type EventArgs = {
  readonly titulo: string;
  readonly calendarioId?: string | undefined;
  readonly descricao?: string | undefined;
  readonly local?: string | undefined;
  readonly diaInteiro: boolean;
  readonly inicio?: number | undefined;
  readonly fim?: number | undefined;
  readonly diaInicio?: string | undefined;
  readonly diaFim?: string | undefined;
  readonly fuso?: string | undefined;
  readonly recorrencia?: string | null | undefined;
  readonly lembretes?: number[] | undefined;
};
type EventEditArgs = Omit<EventArgs, 'titulo' | 'diaInteiro'> & {
  readonly id: string;
  readonly titulo?: string | undefined;
  readonly diaInteiro?: boolean | undefined;
  readonly ocorrencia?: number | undefined;
};
type EventDeleteArgs = { readonly id: string; readonly ocorrencia?: number | undefined };
type ReminderArgs = {
  readonly titulo: string;
  readonly quando: number;
  readonly recorrencia?: string | null | undefined;
};
type HabitArgs = {
  readonly id: string;
  readonly dia?: string | undefined;
  readonly marcado: boolean;
};
type JournalArgs = { readonly texto: string };
type FinanceArgs = {
  readonly tipo: 'expense' | 'income';
  readonly valorCents: number;
  readonly contaId: string;
  readonly categoriaId: string;
  readonly descricao: string;
  readonly dia?: string | undefined;
};

const titleText = (message: string) =>
  z.string().trim().min(1, message).max(300, 'Use no máximo 300 caracteres.');

const textoSchema = z
  .string()
  .min(1, 'Escreva o texto.')
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= MCP_LIMITS.maxWriteBytes,
    `O texto passa de ${String(MCP_LIMITS.maxWriteBytes)} bytes.`,
  );

const textoDaNotaSchema = z
  .string()
  .refine(
    (value) => new TextEncoder().encode(value).byteLength <= MCP_LIMITS.maxWriteBytes,
    `O texto passa de ${String(MCP_LIMITS.maxWriteBytes)} bytes.`,
  )
  .default('');

const compactText = (value: string): string =>
  value
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/"/gu, "'")
    .trim();

function dateTimeLabel(at: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

function dayLabel(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date ?? ''}/${month ?? ''}/${year ?? ''}`;
}

function whenLabel(
  input: {
    startAt?: number | undefined;
    startDate?: string | undefined;
    rrule?: string | null | undefined;
  },
  timeZone: string,
): string {
  const when =
    input.startAt !== undefined
      ? ` em ${dateTimeLabel(input.startAt, timeZone)}`
      : input.startDate !== undefined
        ? ` em ${dayLabel(input.startDate)}`
        : '';
  const repeats = input.rrule === undefined || input.rrule === null ? '' : ' (repete)';
  return `${when}${repeats}`;
}

const cutPoints = (value: string, max: number): string => {
  const points = Array.from(value);
  return points.length <= max ? value : points.slice(0, max).join('');
};

const subtitle = (value: string): string => cutPoints(compactText(value), 80);

const quoted = (value: string): string => `"${subtitle(value)}"`;

const calendarLabel = (value: string): string => cutPoints(compactText(value), 60);

function clientIdOf(ctx: Ctx): string {
  const id = ctx.actor.type === 'mcp' ? ctx.actor.id : undefined;
  if (id === undefined) {
    throw new McpToolError(MCP_TOOL_INTERNAL_RPC, MCP_TOOL_INTERNAL_MESSAGE);
  }
  return id;
}

function itemOutput(entityType: string, id: string, title: string): McpToolOutput {
  return { entityType, entityIds: [id], data: { id, titulo: title } };
}

interface RequestInput {
  readonly tool: string;
  readonly args: unknown;
  readonly summary: string;
  readonly itemUpdatedAt: number;
  readonly subtaskCount?: number | undefined;
}

function approvalOutput(deps: McpToolDeps, ctx: Ctx, input: RequestInput): McpToolOutput {
  const approval = deps.approvals.create(ctx, {
    clientId: clientIdOf(ctx),
    tool: input.tool,
    args: input.args as JsonObject,
    summary: input.summary,
    itemUpdatedAt: input.itemUpdatedAt,
    ...(input.subtaskCount === undefined ? {} : { subtaskCount: input.subtaskCount }),
  });
  return {
    entityType: 'mcp_approval',
    entityIds: [approval.id],
    data: {
      pedido: {
        id: approval.id,
        status: 'pending',
        resumo: approval.summary,
        expiraEm: approval.expiresAt,
      },
    },
  };
}

function todayOf(deps: McpToolDeps, ctx: Ctx): string {
  return formatDay(ctx.now(), userTimeZone(deps.core.db, ctx.userId));
}

function withFreshBlockIds(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withFreshBlockIds);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const record = { ...(value as Record<string, unknown>) };
  const attrs = record['attrs'];
  if (attrs !== null && typeof attrs === 'object' && 'blockId' in attrs) {
    record['attrs'] = { ...(attrs as Record<string, unknown>), blockId: newId() };
  }
  if ('content' in record) {
    record['content'] = withFreshBlockIds(record['content']);
  }
  return record;
}

function appendMarkdown(
  deps: McpToolDeps,
  ctx: Ctx,
  pageId: string,
  texto: string,
): { id: string; titulo: string } {
  deps.gate.assertPageAllowed(ctx.userId, pageId);
  const page = deps.services.pages.get(ctx, pageId);
  const addition = markdownToDoc(texto);
  const blocks = withFreshBlockIds(addition.content) as EditorBlock[];
  const doc: EditorDoc = {
    ...page.doc,
    content: [...page.doc.content, ...blocks],
  };
  deps.services.pages.saveContent(ctx, pageId, { baseRevision: page.revision, doc });
  return { id: page.id, titulo: page.title };
}

function liveSubpageCount(deps: McpToolDeps, id: string): number {
  const seen = new Set<string>([id]);
  let level: string[] = [id];
  let count = 0;
  while (level.length > 0) {
    const rows = deps.core.db
      .select({ id: pages.id })
      .from(pages)
      .where(and(inArray(pages.parentId, level), isNull(pages.deletedAt)))
      .all();
    level = [];
    for (const row of rows) {
      if (seen.has(row.id)) {
        continue;
      }
      seen.add(row.id);
      count += 1;
      level.push(row.id);
    }
  }
  return count;
}

function noteState(deps: McpToolDeps, ctx: Ctx, id: string): ItemState {
  deps.gate.assertPageAllowed(ctx.userId, id);
  deps.gate.assertSubtreeAllowed(ctx.userId, id);
  const page = deps.services.pages.get(ctx, id);
  return {
    updatedAt: Math.max(page.updatedAt, page.contentUpdatedAt ?? 0),
    title: page.title,
    subtaskCount: liveSubpageCount(deps, id),
  };
}

function taskState(deps: McpToolDeps, ctx: Ctx, id: string): ItemState {
  const task = deps.services.tasks.get(ctx, id);
  return { updatedAt: task.updatedAt, title: task.title, subtaskCount: task.subtasks.length };
}

function eventDetail(deps: McpToolDeps, ctx: Ctx, id: string): EventDetail {
  return deps.services.events.get(ctx, id);
}

function eventState(deps: McpToolDeps, ctx: Ctx, id: string): ItemState {
  const event = eventDetail(deps, ctx, id);
  return { updatedAt: event.updatedAt, title: event.title };
}

function resolveCalendar(
  deps: McpToolDeps,
  ctx: Ctx,
  calendarId: string | undefined,
): CalendarSummary {
  const items = deps.services.calendars.list(ctx).items;
  if (calendarId !== undefined) {
    const found = items.find((item) => item.id === calendarId);
    if (found === undefined) {
      throw new NotFoundError('Calendário não encontrado.');
    }
    return found;
  }
  return (
    items.find((item) => item.isDefault) ?? items[0] ?? deps.services.calendars.ensureDefault(ctx)
  );
}

function isGoogle(calendar: CalendarSummary): boolean {
  return calendar.origin === 'google';
}

interface EventCreatePlan {
  readonly calendar: CalendarSummary;
  readonly input: z.output<typeof eventCreateInputSchema>;
}

interface EventUpdatePlan {
  readonly detail: EventDetail;
  readonly input: z.output<typeof eventUpdateInputSchema>;
}

function planEventCreate(deps: McpToolDeps, ctx: Ctx, args: EventArgs): EventCreatePlan {
  const calendar = resolveCalendar(deps, ctx, args.calendarioId);
  const candidate = {
    calendarId: calendar.id,
    title: args.titulo,
    ...(args.descricao === undefined ? {} : { description: args.descricao }),
    ...(args.local === undefined ? {} : { location: args.local }),
    allDay: args.diaInteiro,
    ...(args.inicio === undefined ? {} : { startAt: args.inicio }),
    ...(args.fim === undefined ? {} : { endAt: args.fim }),
    ...(args.diaInicio === undefined ? {} : { startDate: args.diaInicio }),
    ...(args.diaFim === undefined ? {} : { endDate: args.diaFim }),
    timeZone: args.fuso ?? userTimeZone(deps.core.db, ctx.userId),
    ...(args.recorrencia === undefined ? {} : { rrule: args.recorrencia }),
    ...(args.lembretes === undefined ? {} : { reminderMinutes: args.lembretes }),
  };
  const parsed = eventCreateInputSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? MCP_TOOL_INVALID_MESSAGE);
  }
  return { calendar, input: parsed.data };
}

function planEventUpdate(
  deps: McpToolDeps,
  ctx: Ctx,
  args: EventEditArgs,
  current?: EventDetail,
): EventUpdatePlan {
  const detail = current ?? eventDetail(deps, ctx, args.id);
  if (detail.rrule !== null && args.ocorrencia === undefined) {
    throw new ValidationError('Numa série recorrente, informe a ocorrência que vai mudar.');
  }
  const scope: EventScope = detail.rrule === null ? 'all' : 'this';
  const candidate = {
    baseRevision: detail.revision,
    scope,
    ...(args.ocorrencia === undefined ? {} : { occurrence: args.ocorrencia }),
    ...(args.calendarioId === undefined ? {} : { calendarId: args.calendarioId }),
    ...(args.titulo === undefined ? {} : { title: args.titulo }),
    ...(args.descricao === undefined ? {} : { description: args.descricao }),
    ...(args.local === undefined ? {} : { location: args.local }),
    ...(args.diaInteiro === undefined ? {} : { allDay: args.diaInteiro }),
    ...(args.inicio === undefined ? {} : { startAt: args.inicio }),
    ...(args.fim === undefined ? {} : { endAt: args.fim }),
    ...(args.diaInicio === undefined ? {} : { startDate: args.diaInicio }),
    ...(args.diaFim === undefined ? {} : { endDate: args.diaFim }),
    ...(args.fuso === undefined ? {} : { timeZone: args.fuso }),
    ...(args.recorrencia === undefined ? {} : { rrule: args.recorrencia }),
    ...(args.lembretes === undefined ? {} : { reminderMinutes: args.lembretes }),
  };
  const parsed = eventUpdateInputSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? MCP_TOOL_INVALID_MESSAGE);
  }
  return { detail, input: parsed.data };
}

const EVENT_FIELD_LABELS: readonly { readonly key: keyof EventEditArgs; readonly label: string }[] =
  [
    { key: 'titulo', label: 'título' },
    { key: 'descricao', label: 'descrição' },
    { key: 'local', label: 'local' },
    { key: 'inicio', label: 'horário' },
    { key: 'fim', label: 'horário' },
    { key: 'diaInicio', label: 'horário' },
    { key: 'diaFim', label: 'horário' },
    { key: 'diaInteiro', label: 'horário' },
    { key: 'fuso', label: 'horário' },
    { key: 'recorrencia', label: 'recorrência' },
    { key: 'lembretes', label: 'lembretes' },
  ];

function editEventSummary(
  args: EventEditArgs,
  source: CalendarSummary,
  target: CalendarSummary,
  title: string,
  timeZone: string,
): string {
  const labels: string[] = [];
  for (const field of EVENT_FIELD_LABELS) {
    if (args[field.key] !== undefined && !labels.includes(field.label)) {
      labels.push(field.label);
    }
  }
  const newStart =
    args.inicio !== undefined
      ? dateTimeLabel(args.inicio, timeZone)
      : args.diaInicio !== undefined
        ? dayLabel(args.diaInicio)
        : undefined;
  if (newStart !== undefined) {
    labels[labels.indexOf('horário')] = `horário para ${newStart}`;
  }
  const calendarPart =
    source.id === target.id
      ? `calendário ${calendarLabel(source.name)}${isGoogle(source) ? ' (Google)' : ''}`
      : `calendário ${calendarLabel(source.name)} → ${calendarLabel(target.name)}${isGoogle(target) ? ' (Google)' : ''}`;
  return `Editar o evento ${quoted(title)}: ${[...labels, calendarPart].join(', ')}`;
}

function criarNota(deps: McpToolDeps, ctx: Ctx, args: NoteCreateArgs): McpToolOutput {
  if (args.pastaId !== undefined) {
    deps.gate.assertPageAllowed(ctx.userId, args.pastaId);
  }
  const page = deps.services.pages.create(ctx, {
    title: args.titulo,
    ...(args.pastaId === undefined ? {} : { parentId: args.pastaId }),
    doc: markdownToDoc(args.texto),
  });
  return itemOutput('page', page.id, page.title);
}

function acrescentarNaNota(deps: McpToolDeps, ctx: Ctx, args: NoteArgs): McpToolOutput {
  const page = appendMarkdown(deps, ctx, args.id, args.texto);
  return itemOutput('page', page.id, page.titulo);
}

function renomearNota(deps: McpToolDeps, ctx: Ctx, args: NoteRenameArgs): McpToolOutput {
  deps.gate.assertPageAllowed(ctx.userId, args.id);
  const page = deps.services.pages.update(ctx, args.id, { title: args.titulo });
  return itemOutput('page', page.id, page.title);
}

function criarTarefa(deps: McpToolDeps, ctx: Ctx, args: TaskArgs): McpToolOutput {
  const task = deps.services.tasks.create(ctx, {
    title: args.titulo,
    ...(args.projetoId === undefined ? {} : { projectId: args.projetoId }),
    ...(args.prazo === undefined ? {} : { dueDate: args.prazo }),
    ...(args.prioridade === undefined ? {} : { priority: args.prioridade }),
  });
  if (args.foco === true) {
    deps.services.taskFocus.mark(ctx, task.id, weekStartOf(todayOf(deps, ctx)));
  }
  return itemOutput('task', task.id, task.title);
}

function editarTarefa(deps: McpToolDeps, ctx: Ctx, args: TaskEditArgs): McpToolOutput {
  let current = deps.services.tasks.get(ctx, args.id);
  const patch = {
    ...(args.titulo === undefined ? {} : { title: args.titulo }),
    ...(args.projetoId === undefined ? {} : { projectId: args.projetoId }),
    ...(args.prazo === undefined ? {} : { dueDate: args.prazo }),
    ...(args.prioridade === undefined ? {} : { priority: args.prioridade }),
    ...(args.status === 'cancelled' ? { status: args.status } : {}),
  };
  if (Object.keys(patch).length > 0) {
    current = deps.services.tasks.update(ctx, args.id, {
      baseRevision: current.revision,
      ...patch,
    });
  }
  if (args.status === 'done' && current.status !== 'done') {
    deps.services.tasks.complete(ctx, args.id, { baseRevision: current.revision });
  } else if (args.status === 'open' && current.status !== 'open') {
    deps.services.tasks.reopen(ctx, args.id, { baseRevision: current.revision });
  }
  if (args.foco !== undefined) {
    const weekStart = weekStartOf(todayOf(deps, ctx));
    if (args.foco) {
      deps.services.taskFocus.mark(ctx, args.id, weekStart);
    } else {
      deps.services.taskFocus.unmark(ctx, args.id, weekStart);
    }
  }
  const latest = deps.services.tasks.get(ctx, args.id);
  return itemOutput('task', latest.id, latest.title);
}

function concluirTarefa(deps: McpToolDeps, ctx: Ctx, args: TaskIdArgs): McpToolOutput {
  const current = deps.services.tasks.get(ctx, args.id);
  const result = deps.services.tasks.complete(ctx, args.id, { baseRevision: current.revision });
  return itemOutput('task', result.task.id, result.task.title);
}

function reabrirTarefa(deps: McpToolDeps, ctx: Ctx, args: TaskIdArgs): McpToolOutput {
  const current = deps.services.tasks.get(ctx, args.id);
  const task = deps.services.tasks.reopen(ctx, args.id, { baseRevision: current.revision });
  return itemOutput('task', task.id, task.title);
}

function createEventPlan(deps: McpToolDeps, ctx: Ctx, plan: EventCreatePlan): McpToolOutput {
  const event = deps.services.events.create(ctx, plan.input);
  return itemOutput('event', event.id, event.title);
}

function applyEventUpdate(
  deps: McpToolDeps,
  ctx: Ctx,
  args: EventEditArgs,
  plan: EventUpdatePlan,
): McpToolOutput {
  const result = deps.services.events.update(ctx, args.id, plan.input);
  return itemOutput('event', result.eventId, args.titulo ?? plan.detail.title);
}

function criarLembrete(deps: McpToolDeps, ctx: Ctx, args: ReminderArgs): McpToolOutput {
  const reminder = deps.services.reminders.create(ctx, {
    title: args.titulo,
    dueAt: args.quando,
    ...(args.recorrencia === undefined ? {} : { rrule: args.recorrencia }),
  });
  return itemOutput('reminder', reminder.id, reminder.title);
}

function habitValueOf(deps: McpToolDeps, ctx: Ctx, habitId: string, day: string): number {
  const row = deps.core.db
    .select({ value: habitLogs.value })
    .from(habitLogs)
    .where(
      and(
        eq(habitLogs.userId, ctx.userId),
        eq(habitLogs.habitId, habitId),
        eq(habitLogs.day, day),
        isNull(habitLogs.deletedAt),
      ),
    )
    .get();
  return row?.value ?? 0;
}

function marcarHabito(deps: McpToolDeps, ctx: Ctx, args: HabitArgs): McpToolOutput {
  const habit = deps.services.habits.get(ctx, args.id);
  const day = args.dia ?? todayOf(deps, ctx);
  if (!args.marcado) {
    deps.services.habits.clearLog(ctx, args.id, day);
    return itemOutput('habit_log', habit.id, habit.title);
  }
  const target = habit.kind === 'check' ? 1 : (habit.target ?? 1);
  if (habitValueOf(deps, ctx, args.id, day) < target) {
    deps.services.habits.setLog(ctx, args.id, day, target);
  }
  return itemOutput('habit_log', habit.id, habit.title);
}

function escreverNoDiario(deps: McpToolDeps, ctx: Ctx, args: JournalArgs): McpToolOutput {
  const day = todayOf(deps, ctx);
  const opened = deps.services.journal.open(ctx, day);
  const page = appendMarkdown(deps, ctx, opened.pageId, args.texto);
  return itemOutput('page', page.id, page.titulo);
}

function lancarFinanca(deps: McpToolDeps, ctx: Ctx, args: FinanceArgs): McpToolOutput {
  const transaction = deps.services.financeTransactions.create(ctx, {
    kind: args.tipo,
    day: args.dia ?? todayOf(deps, ctx),
    amountCents: args.valorCents,
    accountId: args.contaId,
    categoryId: args.categoriaId,
    description: args.descricao,
  });
  return itemOutput('finance_transaction', transaction.id, transaction.description);
}

function apagarNota(deps: McpToolDeps, ctx: Ctx, args: TaskIdArgs): McpToolOutput {
  deps.gate.assertPageAllowed(ctx.userId, args.id);
  const page = deps.services.pages.get(ctx, args.id);
  deps.services.pages.trash(ctx, args.id);
  return itemOutput('page', page.id, page.title);
}

function apagarTarefa(deps: McpToolDeps, ctx: Ctx, args: TaskIdArgs): McpToolOutput {
  const task = deps.services.tasks.get(ctx, args.id);
  deps.services.tasks.remove(ctx, args.id);
  return itemOutput('task', task.id, task.title);
}

function apagarEvento(deps: McpToolDeps, ctx: Ctx, args: EventDeleteArgs): McpToolOutput {
  const event = eventToDelete(deps, ctx, args);
  if (args.ocorrencia === undefined) {
    deps.services.events.delete(ctx, args.id, { scope: 'all' });
  } else {
    deps.services.events.delete(ctx, args.id, {
      scope: 'this',
      occurrence: args.ocorrencia,
    });
  }
  return itemOutput('event', event.id, event.title);
}

function eventToDelete(deps: McpToolDeps, ctx: Ctx, args: EventDeleteArgs): EventDetail {
  const event = eventDetail(deps, ctx, args.id);
  if (event.rrule !== null && args.ocorrencia === undefined) {
    throw new ValidationError(
      'Apagar a série inteira fica fora da IA. Informe a ocorrência que vai apagar.',
    );
  }
  return event;
}

export function performWriteAction(
  deps: McpToolDeps,
  ctx: Ctx,
  tool: string,
  args: JsonObject,
): McpToolOutput {
  switch (tool) {
    case 'apagar_nota':
      return apagarNota(deps, ctx, args as unknown as TaskIdArgs);
    case 'apagar_tarefa':
      return apagarTarefa(deps, ctx, args as unknown as TaskIdArgs);
    case 'apagar_evento':
      return apagarEvento(deps, ctx, args as unknown as EventDeleteArgs);
    case 'criar_evento': {
      const createArgs = args as unknown as EventArgs;
      if (createArgs.calendarioId === undefined) {
        throw new ValidationError('O pedido não registra o calendário do evento.');
      }
      const plan = planEventCreate(deps, ctx, createArgs);
      if (!isGoogle(plan.calendar)) {
        throw new ValidationError('Este pedido não envolve o Google.');
      }
      return createEventPlan(deps, ctx, plan);
    }
    case 'editar_evento': {
      const editArgs = args as unknown as EventEditArgs;
      const plan = planEventUpdate(deps, ctx, editArgs);
      const source = resolveCalendar(deps, ctx, plan.detail.calendarId);
      const target = resolveCalendar(deps, ctx, editArgs.calendarioId ?? plan.detail.calendarId);
      if (!isGoogle(source) && !isGoogle(target)) {
        throw new ValidationError('Este pedido não envolve o Google.');
      }
      return applyEventUpdate(deps, ctx, editArgs, plan);
    }
    default:
      throw new ValidationError('Ferramenta fora dos pedidos de aprovação.');
  }
}

export function writeItemState(
  deps: McpToolDeps,
  ctx: Ctx,
  tool: string,
  args: JsonObject,
): ItemState | null {
  switch (tool) {
    case 'apagar_nota':
      return noteState(deps, ctx, (args as unknown as TaskIdArgs).id);
    case 'apagar_tarefa':
      return taskState(deps, ctx, (args as unknown as TaskIdArgs).id);
    case 'apagar_evento':
      return eventState(deps, ctx, (args as unknown as EventDeleteArgs).id);
    case 'editar_evento':
      return eventState(deps, ctx, (args as unknown as EventEditArgs).id);
    default:
      return null;
  }
}

export function isWriteTool(name: string): boolean {
  return WRITE_TOOLS.some((tool) => tool.name === name);
}

export const WRITE_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'criar_nota',
    description: 'Cria uma nota com título, pasta opcional e texto em markdown simples.',
    module: 'notes',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({
      titulo: titleText('Dê um título à nota.'),
      pastaId: idSchema.optional(),
      texto: textoDaNotaSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      return criarNota(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'acrescentar_na_nota',
    description: 'Acrescenta texto ao fim de uma nota, sem reescrever o que já existe.',
    module: 'notes',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema, texto: textoSchema }),
    run(deps, ctx, args): McpToolOutput {
      return acrescentarNaNota(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'renomear_nota',
    description: 'Muda o título de uma nota.',
    module: 'notes',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema, titulo: titleText('Dê um título à nota.') }),
    run(deps, ctx, args): McpToolOutput {
      return renomearNota(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'criar_tarefa',
    description: 'Cria uma tarefa com título, projeto, prazo, prioridade e foco opcionais.',
    module: 'projects',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({
      titulo: titleText('Dê um título à tarefa.'),
      projetoId: idSchema.optional(),
      prazo: daySchema.optional(),
      prioridade: taskPrioritySchema.optional(),
      foco: z.boolean().optional(),
    }),
    run(deps, ctx, args): McpToolOutput {
      return criarTarefa(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'editar_tarefa',
    description: 'Edita título, projeto, prazo, prioridade, status e foco de uma tarefa.',
    module: 'projects',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z
      .strictObject({
        id: idSchema,
        titulo: titleText('Dê um título à tarefa.').optional(),
        projetoId: idSchema.optional(),
        prazo: daySchema.optional(),
        prioridade: taskPrioritySchema.optional(),
        status: taskStatusSchema.optional(),
        foco: z.boolean().optional(),
      })
      .refine(
        (value) => Object.keys(value).some((key) => key !== 'id'),
        'Informe ao menos um campo para editar.',
      ),
    run(deps, ctx, args): McpToolOutput {
      return editarTarefa(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'concluir_tarefa',
    description: 'Marca uma tarefa como concluída.',
    module: 'projects',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      return concluirTarefa(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'reabrir_tarefa',
    description: 'Reabre uma tarefa concluída.',
    module: 'projects',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      return reabrirTarefa(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'criar_evento',
    description: 'Cria um evento ou lembrete de agenda; no Google, vira pedido de aprovação.',
    module: 'agenda',
    scope: 'write',
    requiresApproval: true,
    inputSchema: z.strictObject({
      titulo: titleText('Dê um título ao evento.'),
      calendarioId: idSchema.optional(),
      descricao: z.string().max(2_000).optional(),
      local: z.string().max(300).optional(),
      diaInteiro: z.boolean().default(false),
      inicio: timestampSchema.optional(),
      fim: timestampSchema.optional(),
      diaInicio: daySchema.optional(),
      diaFim: daySchema.optional(),
      fuso: z.string().min(1).max(64).optional(),
      recorrencia: rruleInputSchema.nullable().optional(),
      lembretes: z.array(z.int().min(0).max(10_080)).max(4).optional(),
    }),
    run(deps, ctx, args): McpToolOutput {
      const plan = planEventCreate(deps, ctx, args);
      if (isGoogle(plan.calendar)) {
        return approvalOutput(deps, ctx, {
          tool: 'criar_evento',
          args: { ...args, calendarioId: plan.calendar.id },
          summary: `Criar o evento ${quoted(args.titulo)} no calendário ${calendarLabel(plan.calendar.name)} (Google)${whenLabel(plan.input, plan.input.timeZone)}`,
          itemUpdatedAt: 0,
        });
      }
      return createEventPlan(deps, ctx, plan);
    },
  }),

  defineTool({
    name: 'editar_evento',
    description:
      'Edita um evento; numa série mexe só na ocorrência pedida e no Google vira pedido.',
    module: 'agenda',
    scope: 'write',
    requiresApproval: true,
    inputSchema: z
      .strictObject({
        id: idSchema,
        ocorrencia: timestampSchema.optional(),
        calendarioId: idSchema.optional(),
        titulo: titleText('Dê um título ao evento.').optional(),
        descricao: z.string().max(2_000).optional(),
        local: z.string().max(300).optional(),
        diaInteiro: z.boolean().optional(),
        inicio: timestampSchema.optional(),
        fim: timestampSchema.optional(),
        diaInicio: daySchema.optional(),
        diaFim: daySchema.optional(),
        fuso: z.string().min(1).max(64).optional(),
        recorrencia: rruleInputSchema.nullable().optional(),
        lembretes: z.array(z.int().min(0).max(10_080)).max(4).optional(),
      })
      .superRefine((value, ctx) => {
        for (const key of ['descricao', 'local'] as const) {
          const field = value[key];
          if (field !== undefined && field.trim().length === 0) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: 'Para apagar um campo, edite no app.',
            });
          }
        }
      })
      .refine(
        (value) => Object.keys(value).some((key) => key !== 'id' && key !== 'ocorrencia'),
        'Informe ao menos um campo para editar.',
      ),
    run(deps, ctx, args): McpToolOutput {
      const current = eventDetail(deps, ctx, args.id);
      const plan = planEventUpdate(deps, ctx, args, current);
      const currentCalendar = resolveCalendar(deps, ctx, current.calendarId);
      const targetCalendar = resolveCalendar(deps, ctx, args.calendarioId ?? current.calendarId);
      const taskBlock = (current.taskId ?? null) !== null;
      if (!taskBlock && (isGoogle(currentCalendar) || isGoogle(targetCalendar))) {
        return approvalOutput(deps, ctx, {
          tool: 'editar_evento',
          args: { ...args, calendarioId: targetCalendar.id },
          summary: editEventSummary(
            args,
            currentCalendar,
            targetCalendar,
            args.titulo ?? current.title,
            args.fuso ?? userTimeZone(deps.core.db, ctx.userId),
          ),
          itemUpdatedAt: current.updatedAt,
        });
      }
      return applyEventUpdate(deps, ctx, args, plan);
    },
  }),

  defineTool({
    name: 'criar_lembrete',
    description: 'Cria um lembrete do sino.',
    module: 'agenda',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({
      titulo: titleText('Dê um título ao lembrete.'),
      quando: timestampSchema,
      recorrencia: rruleInputSchema.nullable().optional(),
    }),
    run(deps, ctx, args): McpToolOutput {
      return criarLembrete(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'marcar_habito',
    description: 'Marca ou desmarca um dia de um hábito.',
    module: 'goals',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({
      id: idSchema,
      dia: daySchema.optional(),
      marcado: z.boolean().default(true),
    }),
    run(deps, ctx, args): McpToolOutput {
      return marcarHabito(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'escrever_no_diario',
    description: 'Acrescenta texto ao diário de hoje, criando a nota do dia se faltar.',
    module: 'journal',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({ texto: textoSchema }),
    run(deps, ctx, args): McpToolOutput {
      return escreverNoDiario(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'lancar_financa',
    description: 'Lança uma despesa ou receita simples numa conta, com categoria obrigatória.',
    module: 'finance',
    scope: 'write',
    requiresApproval: false,
    inputSchema: z.strictObject({
      tipo: z.enum(['expense', 'income'], 'Use despesa ou receita.'),
      valorCents: z.int().positive('Informe um valor em centavos maior que zero.'),
      contaId: idSchema,
      categoriaId: idSchema,
      descricao: z.string().trim().min(1, 'Descreva o lançamento.').max(200),
      dia: daySchema.optional(),
    }),
    run(deps, ctx, args): McpToolOutput {
      return lancarFinanca(deps, ctx, args);
    },
  }),

  defineTool({
    name: 'apagar_nota',
    description: 'Manda uma nota para a lixeira; sempre pede aprovação na Cúpula.',
    module: 'notes',
    scope: 'write',
    requiresApproval: true,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const state = noteState(deps, ctx, args.id);
      const count = state.subtaskCount ?? 0;
      const subpages = count === 0 ? '' : ` e ${String(count)} subpágina${count === 1 ? '' : 's'}`;
      return approvalOutput(deps, ctx, {
        tool: 'apagar_nota',
        args,
        summary: `Apagar a nota ${quoted(state.title)}${subpages}`,
        itemUpdatedAt: state.updatedAt,
        subtaskCount: count,
      });
    },
  }),

  defineTool({
    name: 'apagar_tarefa',
    description: 'Apaga uma tarefa e as subtarefas; sempre pede aprovação na Cúpula.',
    module: 'projects',
    scope: 'write',
    requiresApproval: true,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const state = taskState(deps, ctx, args.id);
      const count = state.subtaskCount ?? 0;
      const subtasks = count === 0 ? '' : ` e ${String(count)} subtarefa${count === 1 ? '' : 's'}`;
      return approvalOutput(deps, ctx, {
        tool: 'apagar_tarefa',
        args,
        summary: `Apagar a tarefa ${quoted(state.title)}${subtasks}`,
        itemUpdatedAt: state.updatedAt,
        subtaskCount: count,
      });
    },
  }),

  defineTool({
    name: 'apagar_evento',
    description:
      'Apaga um evento sem recorrência ou uma ocorrência de série; sempre pede aprovação.',
    module: 'agenda',
    scope: 'write',
    requiresApproval: true,
    inputSchema: z.strictObject({ id: idSchema, ocorrencia: timestampSchema.optional() }),
    run(deps, ctx, args): McpToolOutput {
      const event = eventToDelete(deps, ctx, args);
      const summary =
        event.rrule === null
          ? `Apagar o evento ${quoted(event.title)}`
          : `Apagar a ocorrência${args.ocorrencia === undefined ? '' : ` de ${dateTimeLabel(args.ocorrencia, userTimeZone(deps.core.db, ctx.userId))}`} do evento ${quoted(event.title)}`;
      return approvalOutput(deps, ctx, {
        tool: 'apagar_evento',
        args,
        summary,
        itemUpdatedAt: event.updatedAt,
      });
    },
  }),
];
