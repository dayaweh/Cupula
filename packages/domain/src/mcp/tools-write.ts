import { z } from 'zod';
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
import { newId } from '@cupula/db';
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

const subtitle = (value: string): string => value.trim().slice(0, 80);

const quoted = (value: string): string => `"${subtitle(value)}"`;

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

function noteState(deps: McpToolDeps, ctx: Ctx, id: string): ItemState {
  deps.gate.assertPageAllowed(ctx.userId, id);
  const page = deps.services.pages.get(ctx, id);
  return { updatedAt: page.updatedAt, title: page.title };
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

function criarEvento(deps: McpToolDeps, ctx: Ctx, args: EventArgs): McpToolOutput {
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
  const event = deps.services.events.create(ctx, parsed.data);
  return itemOutput('event', event.id, event.title);
}

function editarEvento(
  deps: McpToolDeps,
  ctx: Ctx,
  args: EventEditArgs,
  current?: EventDetail,
): McpToolOutput {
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
  const result = deps.services.events.update(ctx, args.id, parsed.data);
  return itemOutput('event', result.eventId, args.titulo ?? detail.title);
}

function criarLembrete(deps: McpToolDeps, ctx: Ctx, args: ReminderArgs): McpToolOutput {
  const reminder = deps.services.reminders.create(ctx, {
    title: args.titulo,
    dueAt: args.quando,
    ...(args.recorrencia === undefined ? {} : { rrule: args.recorrencia }),
  });
  return itemOutput('reminder', reminder.id, reminder.title);
}

function marcarHabito(deps: McpToolDeps, ctx: Ctx, args: HabitArgs): McpToolOutput {
  const habit = deps.services.habits.get(ctx, args.id);
  const day = args.dia ?? todayOf(deps, ctx);
  if (args.marcado) {
    const value = habit.kind === 'check' ? 1 : (habit.target ?? 1);
    deps.services.habits.setLog(ctx, args.id, day, value);
  } else {
    deps.services.habits.clearLog(ctx, args.id, day);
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
  const event = eventDetail(deps, ctx, args.id);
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

export function performWriteAction(
  deps: McpToolDeps,
  ctx: Ctx,
  tool: string,
  args: JsonObject,
): McpToolOutput {
  switch (tool) {
    case 'criar_nota':
      return criarNota(deps, ctx, args as unknown as NoteCreateArgs);
    case 'acrescentar_na_nota':
      return acrescentarNaNota(deps, ctx, args as unknown as NoteArgs);
    case 'renomear_nota':
      return renomearNota(deps, ctx, args as unknown as NoteRenameArgs);
    case 'criar_tarefa':
      return criarTarefa(deps, ctx, args as unknown as TaskArgs);
    case 'editar_tarefa':
      return editarTarefa(deps, ctx, args as unknown as TaskEditArgs);
    case 'concluir_tarefa':
      return concluirTarefa(deps, ctx, args as unknown as TaskIdArgs);
    case 'reabrir_tarefa':
      return reabrirTarefa(deps, ctx, args as unknown as TaskIdArgs);
    case 'criar_evento':
      return criarEvento(deps, ctx, args as unknown as EventArgs);
    case 'editar_evento':
      return editarEvento(deps, ctx, args as unknown as EventEditArgs);
    case 'criar_lembrete':
      return criarLembrete(deps, ctx, args as unknown as ReminderArgs);
    case 'marcar_habito':
      return marcarHabito(deps, ctx, args as unknown as HabitArgs);
    case 'escrever_no_diario':
      return escreverNoDiario(deps, ctx, args as unknown as JournalArgs);
    case 'lancar_financa':
      return lancarFinanca(deps, ctx, args as unknown as FinanceArgs);
    case 'apagar_nota':
      return apagarNota(deps, ctx, args as unknown as TaskIdArgs);
    case 'apagar_tarefa':
      return apagarTarefa(deps, ctx, args as unknown as TaskIdArgs);
    case 'apagar_evento':
      return apagarEvento(deps, ctx, args as unknown as EventDeleteArgs);
    default:
      throw new ValidationError('Ferramenta de escrita desconhecida.');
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
      texto: z.string().default(''),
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
      const calendar = resolveCalendar(deps, ctx, args.calendarioId);
      if (isGoogle(calendar)) {
        return approvalOutput(deps, ctx, {
          tool: 'criar_evento',
          args,
          summary: `Criar o evento ${quoted(args.titulo)} no calendário ${calendar.name} (Google)`,
          itemUpdatedAt: 0,
        });
      }
      return criarEvento(deps, ctx, args);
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
      .refine(
        (value) => Object.keys(value).some((key) => key !== 'id' && key !== 'ocorrencia'),
        'Informe ao menos um campo para editar.',
      ),
    run(deps, ctx, args): McpToolOutput {
      const current = eventDetail(deps, ctx, args.id);
      const currentCalendar = resolveCalendar(deps, ctx, current.calendarId);
      const targetCalendar = resolveCalendar(deps, ctx, args.calendarioId ?? current.calendarId);
      const taskBlock = (current.taskId ?? null) !== null;
      if (!taskBlock && (isGoogle(currentCalendar) || isGoogle(targetCalendar))) {
        return approvalOutput(deps, ctx, {
          tool: 'editar_evento',
          args,
          summary: `Editar o evento ${quoted(args.titulo ?? current.title)} no calendário ${targetCalendar.name} (Google)`,
          itemUpdatedAt: current.updatedAt,
        });
      }
      return editarEvento(deps, ctx, args, current);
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
    description: 'Lança uma despesa ou receita simples numa conta, com categoria opcional.',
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
      return approvalOutput(deps, ctx, {
        tool: 'apagar_nota',
        args,
        summary: `Apagar a nota ${quoted(state.title)}`,
        itemUpdatedAt: state.updatedAt,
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
      const event = eventDetail(deps, ctx, args.id);
      if (event.rrule !== null && args.ocorrencia === undefined) {
        throw new ValidationError(
          'Apagar a série inteira fica fora da IA. Informe a ocorrência que vai apagar.',
        );
      }
      const summary =
        event.rrule === null
          ? `Apagar o evento ${quoted(event.title)}`
          : `Apagar a ocorrência do evento ${quoted(event.title)}`;
      return approvalOutput(deps, ctx, {
        tool: 'apagar_evento',
        args,
        summary,
        itemUpdatedAt: event.updatedAt,
      });
    },
  }),
];
