import { z } from 'zod';
import {
  AGENDA_SOURCE_IDS,
  agendaRangeBounds,
  agendaSourceIdSchema,
  daySchema,
  dreamStatusSchema,
  entityTypeSchema,
  financeTransactionKindSchema,
  goalStatusSchema,
  idSchema,
  LIMITS,
  MCP_LIMITS,
  monthSchema,
  projectStatusKindSchema,
  travelStatusSchema,
} from '@cupula/contracts';
import type {
  AgendaOccurrence,
  AgendaSourceId,
  Dream,
  DreamDetail,
  DreamLinkTarget,
  Goal,
  GoalDetail,
  Habit,
  JournalDay,
  McpApproval,
  McpModule,
  PersonDetail,
  PersonSummary,
  ProjectCard,
  ProjectDetail,
  SearchHit,
  TaskDetail,
  TaskSummary,
  TravelItinerary,
  TravelItineraryItem,
  TravelTrip,
  TravelTripDetail,
  WeeklyReview,
  EditorDoc,
} from '@cupula/contracts';
import type { JsonObject } from '@cupula/db';
import { personNameKey } from '@cupula/db';
import { addDays, dayStartMs, formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { McpGateError } from '../services/mcp-gate.ts';
import { userTimeZone } from '../services/settings.ts';
import { specialPageKindOf } from '../services/special-page-guard.ts';
import type { ProjectFilters } from '../services/projects.ts';
import { docToMarkdown } from './render.ts';
import {
  aiModulesOf,
  defineTool,
  limited,
  maskDreamMentions,
  maskPersonMentions,
  personLabels,
  sanitizeJson,
} from './tools-base.ts';
import type { McpModuleState, McpTool, McpToolDeps, McpToolOutput } from './tools-base.ts';

const limitSchema = z.coerce
  .number()
  .int()
  .min(1, 'Use ao menos 1 item.')
  .max(MCP_LIMITS.maxItemsPerResponse, 'Use no máximo 50 itens.')
  .default(MCP_LIMITS.maxItemsPerResponse);

const MODULE_BY_ENTITY: Readonly<Record<string, McpModule>> = Object.freeze({
  page: 'notes',
  event: 'agenda',
  routine: 'agenda',
  reminder: 'agenda',
  task: 'projects',
  project: 'projects',
  project_status: 'projects',
  habit: 'goals',
  habit_log: 'goals',
  goal: 'goals',
  goal_checkin: 'goals',
  finance_account: 'finance',
  finance_category: 'finance',
  finance_transaction: 'finance',
  finance_recurrence: 'finance',
  finance_budget: 'finance',
  person: 'people',
  circle: 'people',
  travel_trip: 'travel',
  travel_reservation: 'travel',
  travel_place: 'travel',
  travel_stop: 'travel',
  dream: 'dreams',
  dream_board: 'dreams',
});

const SOURCE_MODULE: Readonly<Record<AgendaSourceId, McpModule>> = Object.freeze({
  events: 'agenda',
  tasks: 'projects',
  routines: 'agenda',
  reminders: 'agenda',
  habits: 'goals',
  finance: 'finance',
  projects: 'projects',
  people: 'people',
  travel: 'travel',
});

const KIND_MODULE: Readonly<Record<AgendaOccurrence['kind'], McpModule>> = Object.freeze({
  event: 'agenda',
  task: 'projects',
  routine: 'agenda',
  reminder: 'agenda',
  habit: 'goals',
  bill: 'finance',
  project: 'projects',
  person: 'people',
  trip: 'travel',
  trip_reservation: 'travel',
  trip_item: 'travel',
});

const TASK_VIEWS = {
  todas: 'all',
  hoje: 'today',
  proximas: 'upcoming',
  atrasadas: 'overdue',
  sem_data: 'no_date',
} as const;

function searchableTypesOf(modules: McpModuleState): string[] {
  const types = Object.entries(MODULE_BY_ENTITY)
    .filter(([, module]) => modules[module])
    .map(([type]) => type);
  if (modules.journal && !types.includes('page')) {
    types.push('page');
  }
  return types;
}

function pageAllowed(deps: McpToolDeps, userId: string, pageId: string): boolean {
  try {
    deps.gate.assertPageAllowed(userId, pageId);
    return true;
  } catch (error) {
    if (error instanceof McpGateError) {
      return false;
    }
    throw error;
  }
}

function markdownOf(
  deps: McpToolDeps,
  ctx: Ctx,
  doc: unknown,
): { texto: string; truncado: boolean } {
  const modules = aiModulesOf(deps, ctx.userId);
  let source = doc;
  if (!modules.people) {
    source = maskPersonMentions(source);
  }
  if (!modules.dreams) {
    source = maskDreamMentions(source);
  }
  const rendered = docToMarkdown(source as EditorDoc, { maxChars: MCP_LIMITS.maxNoteChars });
  return { texto: rendered.markdown, truncado: rendered.truncated };
}

function taskData(task: TaskSummary): JsonObject {
  return {
    id: task.id,
    titulo: task.title,
    status: task.status,
    prioridade: task.priority,
    prazo: task.dueDate ?? task.dueAt ?? null,
    projetoId: task.projectId ?? null,
    recorrente: task.rrule !== null,
    concluidaEm: task.completedAt,
  };
}

function taskDetailData(detail: TaskDetail, peopleEnabled: boolean): JsonObject {
  return {
    ...taskData(detail),
    observacoes: detail.notes,
    subtarefas: detail.subtasks.map(taskData),
    pessoas: personLabels(detail.people, peopleEnabled),
    criadaEm: detail.createdAt,
    atualizadaEm: detail.updatedAt,
  };
}

function projectData(card: ProjectCard, cupolaName: string): JsonObject {
  return {
    id: card.id,
    nome: card.name,
    descricao: card.description,
    cupola: cupolaName,
    status: card.status.name,
    statusTipo: card.status.kind,
    prioridade: card.priority,
    inicio: card.startDay,
    prazo: card.dueDay,
    progresso: {
      percentual: card.progress.percent,
      feitas: card.progress.done,
      total: card.progress.total,
    },
    atrasado: card.isOverdue,
  };
}

function projectDetailData(
  detail: ProjectDetail,
  cupolaName: string,
  notesEnabled: boolean,
): JsonObject {
  return {
    ...projectData(detail, cupolaName),
    marcos: detail.milestones.map((milestone) => ({
      titulo: milestone.title,
      dia: milestone.day,
    })),
    nota: notesEnabled ? (detail.note?.title ?? null) : null,
    concluidoEm: detail.closedAt,
  };
}

function agendaTitle(item: AgendaOccurrence): string {
  if (item.kind !== 'person') {
    return item.title;
  }
  return item.meta.personName ?? item.title.replace(/ · .*$/u, '');
}

function agendaData(item: AgendaOccurrence): JsonObject {
  return {
    tipo: item.kind,
    id: item.id,
    titulo: agendaTitle(item),
    inicio: item.start,
    fim: item.end,
    diaInteiro: item.allDay,
    fonte: item.sourceId,
  };
}

function habitData(habit: Habit, streak: JsonObject, period: JsonObject): JsonObject {
  return {
    id: habit.id,
    titulo: habit.title,
    tipo: habit.kind,
    meta: habit.target,
    unidade: habit.unit,
    frequencia: habit.frequency,
    sequencia: streak,
    periodo: period,
  };
}

function goalHidden(goal: Goal, modules: McpModuleState): boolean {
  if (goal.source === 'finance') {
    return !modules.finance;
  }
  if (goal.source === 'project') {
    return !modules.projects;
  }
  return false;
}

function goalData(goal: Goal, modules: McpModuleState): JsonObject {
  const hidden = goalHidden(goal, modules);
  return {
    id: goal.id,
    titulo: goal.title,
    tipo: goal.kind,
    unidade: goal.unit,
    inicial: goal.startValue,
    alvo: goal.targetValue,
    atual: hidden ? null : goal.progress.currentValue,
    percentual: hidden ? null : goal.progress.percent,
    status: goal.progress.status,
    inicio: goal.startDay,
    prazo: goal.dueDay,
    ...(hidden ? { fonteOculta: true } : {}),
  };
}

function goalDetailData(detail: GoalDetail, modules: McpModuleState): JsonObject {
  return {
    ...goalData(detail, modules),
    descricao: detail.description,
    marcos: detail.milestones.map((milestone) => ({
      titulo: milestone.title,
      dia: milestone.dueDay,
      feito: milestone.doneAt !== null,
    })),
    checkins: detail.checkins.map((checkin) => ({ dia: checkin.day, valor: checkin.value })),
  };
}

function personData(person: PersonSummary, tags: ReadonlyMap<string, string>): JsonObject {
  return {
    id: person.id,
    nome: person.name,
    apelido: person.nickname,
    empresa: person.company,
    cargo: person.role,
    circulos: person.circles.map((circle) => circle.name),
    tags: person.tagIds.map((id) => tags.get(id) ?? '').filter((name) => name.length > 0),
    aniversario:
      person.birthday === null ? null : { mes: person.birthday.month, dia: person.birthday.day },
  };
}

function personNameMatches(deps: McpToolDeps, ctx: Ctx, id: string, texto: string): boolean {
  const term = personNameKey(texto);
  const person = deps.services.people.get(ctx, id);
  return [person.name, person.nickname, person.company, person.role].some(
    (value) => value !== null && personNameKey(value).includes(term),
  );
}

function personDetailData(detail: PersonDetail, tags: ReadonlyMap<string, string>): JsonObject {
  return {
    ...personData(detail, tags),
    comoNosConhecemos: detail.metWhere,
    nota: detail.page?.title ?? null,
  };
}

function tripData(trip: TravelTrip): JsonObject {
  return {
    id: trip.id,
    nome: trip.name,
    status: trip.status,
    inicio: trip.startDay,
    fim: trip.endDay,
    dias: trip.days,
    destino:
      trip.destination === null ? null : `${trip.destination.city}, ${trip.destination.country}`,
    paradas: trip.counts.stops,
    orcamentoCents: trip.budgetTotalCents,
  };
}

function itineraryItemData(item: TravelItineraryItem, fallbackDay: string | null): JsonObject {
  return {
    dia: item.day ?? fallbackDay,
    titulo: item.title,
    horario: item.time,
    local: item.place,
    nota: item.derived ? null : item.note,
  };
}

function tripDetailData(
  detail: TravelTripDetail,
  itinerary: TravelItinerary,
  peopleEnabled: boolean,
): JsonObject {
  const roteiro: JsonObject[] = [];
  for (const day of [...itinerary.days, itinerary.undated]) {
    for (const item of day.items) {
      roteiro.push(itineraryItemData(item, day.day));
    }
  }
  const next = detail.nextReservation;
  return {
    ...tripData(detail),
    paradas: detail.stops.map((stop) => ({
      cidade: stop.city,
      pais: stop.country,
      inicio: stop.startDay,
      fim: stop.endDay,
      ordem: stop.position,
    })),
    roteiro,
    checklists: detail.checklists.map((checklist) => ({
      nome: checklist.name,
      feitos: checklist.checkedCount,
      total: checklist.itemCount,
    })),
    proximaReserva:
      next === null ? null : { tipo: next.type, titulo: next.title, inicio: next.startAt },
    companheiros: personLabels(detail.companions, peopleEnabled),
  };
}

const DREAM_LINK_MODULE: Readonly<Record<DreamLinkTarget, McpModule>> = Object.freeze({
  goal: 'goals',
  project: 'projects',
  travel_trip: 'travel',
  travel_place: 'travel',
});

function dreamData(dream: Dream, modules: McpModuleState): JsonObject {
  return {
    id: dream.id,
    titulo: dream.title,
    frase: dream.phrase,
    status: dream.status,
    horizonte: {
      tipo: dream.horizon.kind,
      ano: dream.horizon.year,
      dia: dream.horizon.day,
    },
    progresso: dream.progress
      .filter((link) => modules[DREAM_LINK_MODULE[link.targetType]])
      .map((link) => ({
        titulo: link.title,
        rotulo: link.label,
        percentual: link.percent,
        realizado: link.fulfilled,
      })),
  };
}

function dreamDetailData(detail: DreamDetail, modules: McpModuleState): JsonObject {
  return {
    ...dreamData(detail, modules),
    quadros: detail.boards.map((board) => board.name),
  };
}

function hiddenPageText(
  deps: McpToolDeps,
  ctx: Ctx,
  pageId: string | null,
): {
  texto: string | null;
  truncado: boolean;
} {
  if (pageId === null) {
    return { texto: null, truncado: false };
  }
  const page = deps.services.pages.get(ctx, pageId);
  return markdownOf(deps, ctx, page.doc);
}

export const READ_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'buscar',
    description: 'Busca textual nas áreas ligadas, com filtro por tipo, área e data.',
    module: 'always',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      texto: z
        .string()
        .trim()
        .min(1, 'Digite o que procurar.')
        .max(LIMITS.searchQuery, `Use no máximo ${String(LIMITS.searchQuery)} caracteres.`),
      tipos: z.array(entityTypeSchema).min(1).max(20).optional(),
      areaId: idSchema.optional(),
      de: daySchema.optional(),
      ate: daySchema.optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const modules = aiModulesOf(deps, ctx.userId);
      const allowed = searchableTypesOf(modules);
      const allowedSet = new Set(allowed);
      const types =
        args.tipos === undefined ? allowed : args.tipos.filter((type) => allowedSet.has(type));
      if (types.length === 0) {
        return { entityType: 'search', entityIds: [], data: { itens: [], truncado: false } };
      }
      const result = deps.services.search.query(ctx, {
        q: args.texto,
        limit: args.limite,
        entityTypes: types,
        ...(args.areaId === undefined ? {} : { lifeAreaId: args.areaId }),
        ...(args.de === undefined ? {} : { from: args.de }),
        ...(args.ate === undefined ? {} : { to: args.ate }),
      });
      const kept = result.items.filter((hit: SearchHit) => {
        const module =
          hit.entityType === 'page'
            ? hit.special === null || hit.special === undefined
              ? 'notes'
              : 'journal'
            : (MODULE_BY_ENTITY[hit.entityType] ?? null);
        if (module === null || !modules[module]) {
          return false;
        }
        if (hit.entityType === 'person') {
          return personNameMatches(deps, ctx, hit.entityId, args.texto);
        }
        return hit.entityType !== 'page' || pageAllowed(deps, ctx.userId, hit.entityId);
      });
      const hidePageSnippet = !modules.people || !modules.dreams;
      const page = limited(kept, args.limite, result.items.length >= args.limite);
      return {
        entityType: 'search',
        entityIds: page.itens.map((hit) => hit.entityId),
        data: {
          itens: page.itens.map((hit) => ({
            tipo: hit.entityType,
            id: hit.entityId,
            titulo: hit.title,
            trecho:
              hidePageSnippet && hit.entityType === 'page'
                ? null
                : hit.entityType === 'person'
                  ? null
                  : hit.snippet,
            dia: hit.day,
            especial: hit.special ?? null,
          })),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'listar_notas',
    description: 'Lista as notas de uma pasta das Notas.',
    module: 'notes',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      pastaId: idSchema.optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      if (args.pastaId !== undefined) {
        deps.gate.assertPageAllowed(ctx.userId, args.pastaId);
      }
      const result = deps.services.pages.list(ctx, {
        ...(args.pastaId === undefined ? {} : { parentId: args.pastaId }),
        limit: args.limite,
      });
      const kept = result.items.filter((item) => pageAllowed(deps, ctx.userId, item.id));
      const page = limited(kept, args.limite, result.nextCursor !== null);
      return {
        entityType: 'page',
        entityIds: kept.map((item) => item.id),
        data: {
          itens: page.itens.map((item) => ({
            id: item.id,
            titulo: item.title,
            icone: item.icon,
            pastaId: item.parentId,
            temFilhos: item.hasChildren,
            atualizadoEm: item.updatedAt,
          })),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_nota',
    description: 'Lê uma nota das Notas em markdown simples.',
    module: 'notes',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      deps.gate.assertPageAllowed(ctx.userId, args.id);
      const page = deps.services.pages.get(ctx, args.id);
      const markdown = markdownOf(deps, ctx, page.doc);
      const special = specialPageKindOf(deps.core.db, ctx.userId, args.id);
      return {
        entityType: 'page',
        entityIds: [args.id],
        data: {
          id: page.id,
          titulo: page.title,
          texto: markdown.texto,
          truncado: markdown.truncado,
          especial: special === 'journal' ? 'diário' : special === 'review' ? 'revisão' : null,
          atualizadoEm: page.updatedAt,
        },
      };
    },
  }),

  defineTool({
    name: 'listar_tarefas',
    description: 'Lista tarefas por projeto, prazo, status e foco da semana.',
    module: 'projects',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      projetoId: idSchema.optional(),
      visao: z.enum(['todas', 'hoje', 'proximas', 'atrasadas', 'sem_data']).default('todas'),
      status: z.enum(['open', 'done', 'cancelled']).optional(),
      focoSemana: daySchema.optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      let items: TaskSummary[];
      let more = false;
      if (args.projetoId !== undefined) {
        items = deps.services.projects
          .tasks(ctx, args.projetoId)
          .groups.flatMap((group) => group.tasks);
      } else {
        const result = deps.services.tasks.list(ctx, {
          view: TASK_VIEWS[args.visao],
          limit: args.limite,
          ...(args.focoSemana === undefined ? {} : { focusWeek: args.focoSemana }),
        });
        items = result.items;
        more = result.nextCursor !== null;
      }
      if (args.status !== undefined) {
        items = items.filter((task) => task.status === args.status);
      }
      const page = limited(items, args.limite, more);
      return {
        entityType: 'task',
        entityIds: page.itens.map((task) => task.id),
        data: {
          itens: page.itens.map(taskData),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_tarefa',
    description: 'Lê uma tarefa, suas subtarefas e os participantes.',
    module: 'projects',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.tasks.get(ctx, args.id);
      const modules = aiModulesOf(deps, ctx.userId);
      return {
        entityType: 'task',
        entityIds: [args.id],
        data: taskDetailData(detail, modules.people),
      };
    },
  }),

  defineTool({
    name: 'listar_projetos',
    description: 'Lista projetos e cúpulas visíveis.',
    module: 'projects',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      cupolaId: idSchema.optional(),
      status: projectStatusKindSchema.optional(),
      areaId: idSchema.optional(),
      texto: z.string().trim().min(1).max(200).optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const filters: ProjectFilters = {
        ...(args.status === undefined ? {} : { statusKind: args.status }),
        ...(args.areaId === undefined ? {} : { areaId: args.areaId }),
        ...(args.texto === undefined ? {} : { q: args.texto }),
      };
      const cupolas =
        args.cupolaId === undefined
          ? deps.services.cupolas.list(ctx).items
          : [deps.services.cupolas.get(ctx, args.cupolaId)];
      const rows: { card: ProjectCard; cupola: string }[] = [];
      for (const cupola of cupolas) {
        for (const card of deps.services.projects.list(ctx, cupola.id, filters).items) {
          rows.push({ card, cupola: cupola.name });
        }
      }
      const page = limited(rows, args.limite);
      return {
        entityType: 'project',
        entityIds: page.itens.map((row) => row.card.id),
        data: {
          itens: page.itens.map((row) => projectData(row.card, row.cupola)),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_projeto',
    description: 'Lê um projeto, seus marcos e o progresso.',
    module: 'projects',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.projects.get(ctx, args.id);
      const cupola = deps.services.cupolas.get(ctx, detail.cupolaId);
      const modules = aiModulesOf(deps, ctx.userId);
      return {
        entityType: 'project',
        entityIds: [args.id],
        data: projectDetailData(detail, cupola.name, modules.notes),
      };
    },
  }),

  defineTool({
    name: 'ver_agenda',
    description: 'Mostra eventos, rotinas e lembretes num intervalo de até 62 dias.',
    module: 'agenda',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      de: daySchema,
      ate: daySchema,
      fontes: z.array(agendaSourceIdSchema).min(1).max(AGENDA_SOURCE_IDS.length).optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      if (args.ate < args.de) {
        throw new ValidationError('A data final precisa vir depois da inicial.');
      }
      const timeZone = userTimeZone(deps.core.db, ctx.userId);
      const bounds = agendaRangeBounds(
        dayStartMs(args.de, timeZone),
        dayStartMs(addDays(args.ate, 1), timeZone),
      );
      if (!bounds.ok) {
        throw new ValidationError(
          bounds.reason === 'window'
            ? 'O intervalo da agenda vai até 62 dias.'
            : 'A data final passa do limite aceito.',
        );
      }
      const modules = aiModulesOf(deps, ctx.userId);
      const requested = args.fontes ?? AGENDA_SOURCE_IDS;
      const sources = requested.filter((source) => modules[SOURCE_MODULE[source]]);
      if (sources.length === 0) {
        return { entityType: 'agenda', entityIds: [], data: { itens: [], truncado: false } };
      }
      const feed = deps.services.agenda.feed(ctx, {
        from: bounds.from,
        to: bounds.to,
        sources,
        limit: args.limite,
      });
      const kept = feed.items.filter((item) => modules[KIND_MODULE[item.kind]]);
      const page = limited(kept, args.limite, feed.truncated);
      return {
        entityType: 'agenda',
        entityIds: kept.map((item) => item.id),
        data: {
          itens: page.itens.map(agendaData),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'listar_habitos',
    description: 'Lista hábitos com progresso e sequência.',
    module: 'goals',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      arquivados: z.boolean().default(false),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.habits.list(ctx, { archived: args.arquivados });
      const page = limited(list.items, args.limite);
      const timeZone = userTimeZone(deps.core.db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      const from = addDays(today, -27);
      const itens = page.itens.map((habit) => {
        const stats = deps.services.habits.stats(ctx, habit.id, {
          from,
          to: today,
          bucket: 'day',
        });
        return habitData(
          habit,
          {
            unidade: stats.streak.unit,
            atual: stats.streak.current,
            recorde: stats.streak.best,
          },
          {
            feitos: stats.period.done,
            previstos: stats.period.scheduled,
            taxa: stats.period.rate,
          },
        );
      });
      return {
        entityType: 'habit',
        entityIds: page.itens.map((habit) => habit.id),
        data: { itens, truncado: page.truncado },
      };
    },
  }),

  defineTool({
    name: 'listar_metas',
    description: 'Lista metas com progresso.',
    module: 'goals',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      status: goalStatusSchema.optional(),
      arquivadas: z.boolean().default(false),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.goals.list(ctx, {
        archived: args.arquivadas,
        ...(args.status === undefined ? {} : { status: args.status }),
      });
      const page = limited(list.items, args.limite);
      const modules = aiModulesOf(deps, ctx.userId);
      return {
        entityType: 'goal',
        entityIds: page.itens.map((goal) => goal.id),
        data: {
          itens: page.itens.map((goal) => goalData(goal, modules)),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_meta',
    description: 'Lê uma meta, seus marcos e check-ins.',
    module: 'goals',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.goals.get(ctx, args.id);
      return {
        entityType: 'goal',
        entityIds: [args.id],
        data: goalDetailData(detail, aiModulesOf(deps, ctx.userId)),
      };
    },
  }),

  defineTool({
    name: 'resumo_financas',
    description: 'Resumo do mês nas Finanças: patrimônio, receitas, despesas e orçamentos.',
    module: 'finance',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ mes: monthSchema.optional() }),
    run(deps, ctx, args): McpToolOutput {
      const overview = deps.services.financeReports.overview(
        ctx,
        args.mes === undefined ? {} : { month: args.mes },
      );
      return {
        entityType: 'finance_transaction',
        entityIds: [],
        data: {
          mes: overview.month,
          patrimonioCents: overview.netWorthCents,
          receitasCents: overview.incomeCents,
          despesasCents: overview.expenseCents,
          orcamentos: overview.budgets.map((budget) => ({
            categoria: budget.categoryName,
            orcamentoCents: budget.budgetCents,
            gastoCents: budget.spentCents,
            percentual: budget.percent,
          })),
          contas: overview.accounts.map((account) => ({
            nome: account.name,
            tipo: account.kind,
            saldoCents: account.balanceCents,
          })),
          proximasContas: overview.upcomingBills.map((bill) => ({
            dia: bill.day,
            descricao: bill.description,
            valorCents: bill.amountCents,
            tipo: bill.kind,
          })),
        },
      };
    },
  }),

  defineTool({
    name: 'listar_lancamentos',
    description: 'Lista lançamentos das Finanças com filtro.',
    module: 'finance',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      de: daySchema,
      ate: daySchema,
      tipo: financeTransactionKindSchema.optional(),
      contaId: idSchema.optional(),
      categoriaId: idSchema.optional(),
      texto: z.string().trim().min(1).max(200).optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.financeTransactions.list(ctx, {
        from: args.de,
        to: args.ate,
        limit: args.limite,
        ...(args.tipo === undefined ? {} : { kind: args.tipo }),
        ...(args.contaId === undefined ? {} : { accountId: args.contaId }),
        ...(args.categoriaId === undefined ? {} : { categoryId: args.categoriaId }),
        ...(args.texto === undefined ? {} : { q: args.texto }),
      });
      return {
        entityType: 'finance_transaction',
        entityIds: list.items.map((item) => item.id),
        data: {
          itens: list.items.map((item) => ({
            id: item.id,
            dia: item.day,
            tipo: item.kind,
            valorCents: item.amountCents,
            descricao: item.description,
            observacao: item.note,
            categoriaId: item.categoryId,
            contaId: item.accountId,
            status: item.status,
          })),
          totais: {
            receitasCents: list.totals.incomeCents,
            despesasCents: list.totals.expenseCents,
            liquidoCents: list.totals.netCents,
          },
          truncado: list.nextCursor !== null,
        },
      };
    },
  }),

  defineTool({
    name: 'listar_pessoas',
    description: 'Lista pessoas sem telefone, e-mail, foto nem interações.',
    module: 'people',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      texto: z.string().trim().min(1).max(200).optional(),
      circuloId: idSchema.optional(),
      areaId: idSchema.optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.people.list(ctx, {
        limit: args.limite,
        sort: 'name',
        ...(args.texto === undefined ? {} : { q: args.texto }),
        ...(args.circuloId === undefined ? {} : { circleId: args.circuloId }),
        ...(args.areaId === undefined ? {} : { areaId: args.areaId }),
      });
      const tags = new Map(
        deps.services.tags.list(ctx).items.map((tag) => [tag.id, tag.name] as const),
      );
      return {
        entityType: 'person',
        entityIds: list.items.map((person) => person.id),
        data: {
          itens: list.items.map((person) => personData(person, tags)),
          truncado: list.nextCursor !== null,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_pessoa',
    description: 'Lê uma pessoa sem telefone, e-mail, foto nem interações.',
    module: 'people',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.people.get(ctx, args.id);
      const tags = new Map(
        deps.services.tags.list(ctx).items.map((tag) => [tag.id, tag.name] as const),
      );
      return {
        entityType: 'person',
        entityIds: [args.id],
        data: personDetailData(detail, tags),
      };
    },
  }),

  defineTool({
    name: 'listar_viagens',
    description: 'Lista viagens, paradas e orçamento.',
    module: 'travel',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      status: travelStatusSchema.optional(),
      ano: z.coerce.number().int().min(2_000).max(2_100).optional(),
      texto: z.string().trim().min(1).max(200).optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.travelTrips.list(ctx, {
        limit: args.limite,
        sort: 'date',
        ...(args.status === undefined ? {} : { status: args.status }),
        ...(args.ano === undefined ? {} : { year: args.ano }),
        ...(args.texto === undefined ? {} : { q: args.texto }),
      });
      return {
        entityType: 'travel_trip',
        entityIds: list.items.map((trip) => trip.id),
        data: {
          itens: list.items.map(tripData),
          truncado: list.nextCursor !== null,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_viagem',
    description: 'Lê uma viagem, suas paradas e o roteiro.',
    module: 'travel',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.travelTrips.get(ctx, args.id);
      const itinerary = deps.services.travelItinerary.days(ctx, args.id);
      const modules = aiModulesOf(deps, ctx.userId);
      return {
        entityType: 'travel_trip',
        entityIds: [args.id],
        data: tripDetailData(detail, itinerary, modules.people),
      };
    },
  }),

  defineTool({
    name: 'listar_sonhos',
    description: 'Lista sonhos e o progresso do quadro.',
    module: 'dreams',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({
      status: dreamStatusSchema.optional(),
      texto: z.string().trim().min(1).max(200).optional(),
      limite: limitSchema,
    }),
    run(deps, ctx, args): McpToolOutput {
      const list = deps.services.dreams.list(ctx, {
        limit: args.limite,
        sort: 'position',
        ...(args.status === undefined ? {} : { status: args.status }),
        ...(args.texto === undefined ? {} : { q: args.texto }),
      });
      const page = limited(list.items, args.limite, list.nextCursor !== null);
      const modules = aiModulesOf(deps, ctx.userId);
      return {
        entityType: 'dream',
        entityIds: page.itens.map((dream) => dream.id),
        data: {
          itens: page.itens.map((dream) => dreamData(dream, modules)),
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_sonho',
    description: 'Lê um sonho e os quadros a que ele pertence.',
    module: 'dreams',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const detail = deps.services.dreams.get(ctx, args.id);
      return {
        entityType: 'dream',
        entityIds: [args.id],
        data: dreamDetailData(detail, aiModulesOf(deps, ctx.userId)),
      };
    },
  }),

  defineTool({
    name: 'ler_diario',
    description: 'Lê o diário de um dia do próprio dono.',
    module: 'journal',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ dia: daySchema }),
    run(deps, ctx, args): McpToolOutput {
      const day: JournalDay = deps.services.journal.get(ctx, args.dia);
      const page = hiddenPageText(deps, ctx, day.pageId);
      return {
        entityType: 'journal_day',
        entityIds: day.pageId === null ? [] : [day.pageId],
        data: {
          dia: day.day,
          humor: day.mood,
          destaque: day.highlight,
          marcado: day.starred,
          texto: page.texto,
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'ler_revisao',
    description: 'Lê a revisão de uma semana do próprio dono.',
    module: 'journal',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ semana: daySchema }),
    run(deps, ctx, args): McpToolOutput {
      const review: WeeklyReview = deps.services.weeklyReviews.get(ctx, args.semana);
      const page = hiddenPageText(deps, ctx, review.pageId);
      return {
        entityType: 'weekly_review',
        entityIds: review.pageId === null ? [] : [review.pageId],
        data: {
          semana: review.weekStart,
          status: review.status,
          respostas: review.answers,
          destaque: review.highlight,
          texto: page.texto,
          truncado: page.truncado,
        },
      };
    },
  }),

  defineTool({
    name: 'consultar_pedido',
    description: 'Consulta o estado de um pedido de aprovação da IA.',
    module: 'always',
    scope: 'read',
    requiresApproval: false,
    inputSchema: z.strictObject({ id: idSchema }),
    run(deps, ctx, args): McpToolOutput {
      const approval: McpApproval = deps.approvals.get(ctx, args.id);
      return {
        entityType: 'mcp_approval',
        entityIds: [args.id],
        data: {
          id: approval.id,
          ferramenta: approval.tool,
          status: approval.status,
          resumo: approval.summary,
          resultado: sanitizeJson(approval.result),
          criadoEm: approval.createdAt,
          expiraEm: approval.expiresAt,
          decididoEm: approval.decidedAt,
        },
      };
    },
  }),
];
