import { and, eq } from 'drizzle-orm';
import type { SearchQuery, SearchResult } from '@cupula/contracts';
import { eventExceptions, events, projects, routines, scoped, searchIndex } from '@cupula/db';
import type { CupulaDatabase, EventException as EventExceptionRow } from '@cupula/db';
import { addDays, formatDay, weekdayOfDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesException, SeriesInput } from '../recurrence.ts';
import { cupolaRoleOf, resolveLivePageAccess } from './page-access.ts';
import { userTimeZone } from './settings.ts';

export interface SearchService {
  query(ctx: Ctx, input: SearchQuery): SearchResult;
  /** Reconstrói o índice do usuário a partir das tabelas (depois de importar, por exemplo). */
  reindex(ctx: Ctx): { indexed: number };
}

const MAX_SEARCH_FETCH = 100;
const MAX_SEARCH_ROUNDS = 8;

/** Reindexa todas as entidades pesquisáveis de um usuário. Roda dentro de uma transação. */
export function reindexUser(core: Core, userId: string): number {
  // Começa do zero: documento de entidade que não existe mais também sai.
  searchIndex.clearUser(core.handle, userId);
  let indexed = 0;
  for (const type of core.registry.searchableTypes()) {
    const definition = core.registry.get(type);
    for (const row of core.registry.liveRows(core.db, definition, userId)) {
      if (typeof row.id === 'string') {
        core.syncSearch(userId, type, row.id, row);
        indexed += 1;
      }
    }
  }
  return indexed;
}

function toSeriesException(row: EventExceptionRow): SeriesException {
  return {
    recurrenceAt: row.recurrenceAt,
    kind: row.kind,
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
  };
}

/**
 * Dia da próxima ocorrência do evento, no fuso do usuário (2.14 e QA-2-18). Usa a mesma
 * expansão da agenda, com as exceções vivas da série, para uma ocorrência movida ou
 * cancelada não mandar a paleta para o dia errado. Regra inválida no banco não derruba a
 * busca: o resultado continua, só sem data.
 */
function nextEventDay(
  db: CupulaDatabase,
  userId: string,
  now: number,
  eventId: string,
): string | null {
  const row = db
    .select()
    .from(events)
    .where(and(scoped(events, userId), eq(events.id, eventId)))
    .get();
  if (row === undefined) return null;
  const exceptions = db
    .select()
    .from(eventExceptions)
    .where(and(scoped(eventExceptions, userId), eq(eventExceptions.eventId, eventId)))
    .all();
  const series: SeriesInput = {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
    exceptions: exceptions.map(toSeriesException),
  };
  let occurrence;
  try {
    occurrence = nextAfter(series, now, defaultRecurrenceLimits(now));
  } catch {
    return null;
  }
  if (occurrence === null) return null;
  return formatDay(occurrence.startAt, userTimeZone(db, userId));
}

/**
 * Próximo dia da rotina, no fuso do usuário (2.14 e QA-2-12): o primeiro dos próximos sete
 * dias que está em `days_of_week`. Rotina inativa não tem próxima ocorrência.
 */
function nextRoutineDay(
  db: CupulaDatabase,
  userId: string,
  now: number,
  routineId: string,
): string | null {
  const row = db
    .select({ daysOfWeek: routines.daysOfWeek, isActive: routines.isActive })
    .from(routines)
    .where(and(scoped(routines, userId), eq(routines.id, routineId)))
    .get();
  if (row === undefined || !row.isActive) return null;
  const today = formatDay(now, userTimeZone(db, userId));
  const days = new Set(
    row.daysOfWeek
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value)),
  );
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(today, offset);
    if (days.has(weekdayOfDay(day))) return day;
  }
  return null;
}

export function createSearchService(core: Core): SearchService {
  const { db } = core;

  /**
   * O índice não é a única barreira (6.3). Nota de cúpula passa pelo `resolveLivePageAccess`
   * e projeto pela cúpula viva de que a pessoa ainda é membro; o documento morto ou de quem
   * saiu da cúpula não vira resultado.
   */
  function stillVisible(ctx: Ctx, entityType: string, entityId: string): boolean {
    if (entityType === 'page') {
      try {
        resolveLivePageAccess(db, ctx.userId, entityId, 'read');
        return true;
      } catch (error) {
        if (error instanceof NotFoundError) {
          return false;
        }
        throw error;
      }
    }
    if (entityType === 'project') {
      const row = db
        .select({ cupolaId: projects.cupolaId, deletedAt: projects.deletedAt })
        .from(projects)
        .where(eq(projects.id, entityId))
        .get();
      if (row === undefined || row.deletedAt !== null) {
        return false;
      }
      return cupolaRoleOf(db, row.cupolaId, ctx.userId) !== null;
    }
    return true;
  }

  return {
    query(ctx, input) {
      // Tipo desconhecido é erro de validação, e não um filtro que nunca casa.
      input.entityTypes?.forEach((type) => core.registry.get(type));
      const wanted = Number.isFinite(input.limit) ? Math.max(1, Math.trunc(input.limit)) : 1;
      let fetchLimit = Math.min(wanted, MAX_SEARCH_FETCH);
      let hits: ReturnType<typeof searchIndex.query> = [];
      let visible: ReturnType<typeof searchIndex.query> = [];
      for (let round = 0; round < MAX_SEARCH_ROUNDS; round += 1) {
        hits = searchIndex.query(core.handle, {
          userId: ctx.userId,
          q: input.q,
          limit: fetchLimit,
          ...(input.entityTypes === undefined ? {} : { entityTypes: input.entityTypes }),
        });
        visible = hits.filter((hit) => stillVisible(ctx, hit.entityType, hit.entityId));
        if (
          visible.length >= wanted ||
          hits.length < fetchLimit ||
          fetchLimit >= MAX_SEARCH_FETCH
        ) {
          break;
        }
        fetchLimit = Math.min(fetchLimit * 2, MAX_SEARCH_FETCH);
      }
      visible = visible.slice(0, wanted);
      const now = ctx.now();
      return {
        items: visible.map((hit) => ({
          entityType: hit.entityType,
          entityId: hit.entityId,
          title: hit.title,
          snippet: hit.snippet,
          // A paleta abre o item no dia da ocorrência, não no dia de hoje (2.14).
          day:
            hit.entityType === 'event'
              ? nextEventDay(db, ctx.userId, now, hit.entityId)
              : hit.entityType === 'routine'
                ? nextRoutineDay(db, ctx.userId, now, hit.entityId)
                : null,
        })),
      };
    },

    reindex(ctx) {
      return core.transaction(() => ({ indexed: reindexUser(core, ctx.userId) }));
    },
  };
}
