import { and, asc, eq, gt, isNotNull, lt, or } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  EventCreateInput,
  EventDetail,
  EventLinkPageInput,
  EventList,
  EventListQuery,
  EventMoveInput,
  EventRemindersInput,
  EventScope,
  EventScopeQuery,
  EventUpdateInput,
  EventWriteResult,
} from '@cupula/contracts';
import { events, newId, scoped, touch } from '@cupula/db';
import type { CalendarEvent as EventRow } from '@cupula/db';
import { formatDay, resolveTimeZone } from '../calendar-time.ts';
import { afterKeyCursor, encodeCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesInput } from '../recurrence.ts';
import {
  assertBaseRevision,
  assertLivePage,
  cancelOccurrenceThis,
  createValues,
  deleteWholeSeries,
  EVENT_DELETE_TYPE,
  EVENT_OCCURRENCE_TYPE,
  EVENT_SERIES_TYPE,
  eventDeleteUndo,
  eventOccurrenceUndo,
  eventSeriesUndo,
  effectiveOccurrence,
  findCalendarRow,
  findEventRow,
  listExceptionRows,
  normalizeReminderMinutes,
  occurrenceEntityId,
  seriesEntityId,
  splitSeriesForDelete,
  splitSeriesForUpdate,
  toEventDetail,
  toEventSummary,
  updateValues,
  writeOccurrenceThis,
} from './events-occurrences.ts';
import type { EventPatch } from './events-occurrences.ts';
import { createRemindersService } from './reminders.ts';

/**
 * `EventsService` (contrato da fase 2, seções 2.1, 2.2, 2.8, 2.10 e 4.3).
 *
 * A série é a linha de `events`; a ocorrência só existe na leitura. Toda escrita confere
 * a revisão (`409`), valida a ocorrência contra a regra e grava um retrato suficiente para
 * desfazer: `event_series` na divisão e `event_delete` na exclusão da série inteira.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * Rodadas de leitura da lista quando séries já terminadas são descartadas (REV-2-12).
 * Cada rodada lê `limit + 1` linhas; o teto impede uma varredura sem fim num cofre em que
 * quase toda série já acabou.
 */
const LIST_SCAN_ROUNDS = 20;

/** Janela opcional da leitura de uma série (`GET /events/:id`). */
export interface EventGetOptions {
  readonly from?: number;
  readonly to?: number;
  /** Garante a exceção desta ocorrência mesmo que ela esteja fora da janela. */
  readonly occurrence?: number;
}

export interface EventsService {
  list(ctx: Ctx, query: EventListQuery): EventList;
  get(ctx: Ctx, id: string, options?: EventGetOptions): EventDetail;
  create(ctx: Ctx, input: EventCreateInput): EventDetail;
  update(ctx: Ctx, id: string, input: EventUpdateInput): EventWriteResult;
  /** Arrastar e redimensionar: `update` de início/fim ou das datas (4.3). */
  move(ctx: Ctx, id: string, input: EventMoveInput): EventWriteResult;
  delete(ctx: Ctx, id: string, query: EventScopeQuery): EventWriteResult;
  /** Duplica a ocorrência como evento único, sem regra e sem exceções (4.3). */
  duplicate(ctx: Ctx, id: string, input: { readonly occurrence: number }): EventDetail;
  setReminders(ctx: Ctx, id: string, input: EventRemindersInput): EventDetail;
  linkPage(ctx: Ctx, id: string, input: EventLinkPageInput): EventDetail;
}

/**
 * A série ainda tem ocorrência que alcança a janela? Série com `UNTIL`/`COUNT` no passado
 * não passa pela faixa e não pode aparecer na lista só por ter `rrule` (REV-2-12).
 *
 * Série **sem fim declarado** nunca termina: fica na lista sem expandir nada. A conta só
 * acontece para quem tem `COUNT` ou `UNTIL`, e o expansor avança o `dtstart` por períodos
 * até a janela, então nem a série de 1970 custa caro (SEG-2-01).
 *
 * Regra corrompida **não** esconde a série: a lista é resumo de leitura, e a expansão do
 * feed é quem reclama da regra.
 */
function seriesReachesFrom(row: EventRow, from: number, now: number): boolean {
  if (row.rrule === null) {
    return true;
  }
  if (!/(?:^|;)COUNT=|(?:^|;)UNTIL=/.test(row.rrule)) {
    return true;
  }
  const duration = Math.max(0, row.endAt - row.startAt);
  const series: SeriesInput = {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
  };
  try {
    return nextAfter(series, from - duration - 1, defaultRecurrenceLimits(now)) !== null;
  } catch {
    return true;
  }
}

/** Valida a janela de leitura da série (6.4): as duas pontas ou nenhuma. */
function readWindow(options: EventGetOptions | undefined): { from: number; to: number } | null {
  if (options === undefined) {
    return null;
  }
  const { from, to } = options;
  if (from === undefined && to === undefined) {
    return null;
  }
  if (from === undefined || to === undefined) {
    throw new ValidationError('Informe o início e o fim da janela juntos.');
  }
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    throw new ValidationError('Intervalo da consulta inválido.');
  }
  if (to - from > LIMITS.agendaWindowDays * DAY_MS) {
    throw new ValidationError('A janela da consulta passa de 62 dias.');
  }
  return { from, to };
}

function requireOccurrence(occurrence: number | undefined): number {
  if (occurrence === undefined) {
    throw new ValidationError('Escopo por ocorrência exige a ocorrência.');
  }
  return occurrence;
}

function updatePatch(input: EventUpdateInput): EventPatch {
  return {
    ...(input.calendarId === undefined ? {} : { calendarId: input.calendarId }),
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.description === undefined ? {} : { description: input.description }),
    ...(input.location === undefined ? {} : { location: input.location }),
    ...(input.linkUrl === undefined ? {} : { linkUrl: input.linkUrl }),
    ...(input.allDay === undefined ? {} : { allDay: input.allDay }),
    ...(input.startAt === undefined ? {} : { startAt: input.startAt }),
    ...(input.endAt === undefined ? {} : { endAt: input.endAt }),
    ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
    ...(input.endDate === undefined ? {} : { endDate: input.endDate }),
    ...(input.timeZone === undefined ? {} : { timeZone: input.timeZone }),
    ...(input.travelMinutes === undefined ? {} : { travelMinutes: input.travelMinutes }),
    ...(input.rrule === undefined ? {} : { rrule: input.rrule }),
    ...(input.reminderMinutes === undefined ? {} : { reminderMinutes: input.reminderMinutes }),
    ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
    ...(input.status === undefined ? {} : { status: input.status }),
  };
}

function movePatch(input: EventMoveInput): EventPatch {
  return {
    ...(input.allDay === undefined ? {} : { allDay: input.allDay }),
    ...(input.start === undefined ? {} : { startAt: input.start }),
    ...(input.end === undefined ? {} : { endAt: input.end }),
    ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
    ...(input.endDate === undefined ? {} : { endDate: input.endDate }),
  };
}

export function createEventsService(core: Core): EventsService {
  const { db } = core;
  // Limpeza das pendentes de lembrete ao editar ou apagar (2.11). O job do horizonte recria
  // no próximo ciclo o que continuar valendo, e a linha já disparada nunca volta.
  const reminders = createRemindersService(core);

  function detailOf(ctx: Ctx, id: string, options?: EventGetOptions): EventDetail {
    const row = findEventRow(db, ctx.userId, id);
    const window = readWindow(options);
    const occurrence = options?.occurrence;
    if (occurrence !== undefined && !Number.isFinite(occurrence)) {
      throw new ValidationError('Ocorrência inválida.');
    }
    return toEventDetail(row, listExceptionRows(db, ctx.userId, id, window, occurrence));
  }

  /** Núcleo de `update` e `move`: escolhe o escopo e exige a revisão dentro da transação. */
  function writeUpdate(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    scopeInput: EventScope | undefined,
    occurrenceInput: number | undefined,
    patch: EventPatch,
    withActivity: boolean,
  ): EventWriteResult {
    const current = findEventRow(db, ctx.userId, id);
    // Em evento único o escopo é ignorado (2.10): não há "outra ocorrência" para poupar.
    const scope: EventScope = current.rrule === null ? 'all' : (scopeInput ?? 'all');

    if (scope === 'following') {
      const occurrence = requireOccurrence(occurrenceInput);
      const newEventId = newId();
      const entityId = seriesEntityId(id, newEventId, occurrence);
      const outcome = core.mutateWithActivity(
        ctx,
        {
          action: 'update',
          entityType: EVENT_SERIES_TYPE,
          entityId,
          summary: 'Série de evento dividida',
          snapshot: () => eventSeriesUndo.snapshot(db, ctx.userId, entityId),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertBaseRevision(row, baseRevision);
          const result = splitSeriesForUpdate(db, core, ctx, row, patch, occurrence, newEventId);
          // Editar "este e os próximos" muda a série: as pendentes futuras das duas saem.
          reminders.clearPendingForItem(ctx, 'event', id);
          reminders.clearPendingForItem(ctx, 'event', newEventId);
          return result;
        },
      );
      return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
    }

    if (scope === 'this') {
      // A exceção não é entidade de topo (3.4); o histórico guarda o retrato da ocorrência
      // (a exceção viva ou a ausência dela) para o desfazer devolver o estado exato, inclusive
      // removendo a exceção criada por um arrasto (QA-2-15).
      const occurrence = requireOccurrence(occurrenceInput);
      const entityId = occurrenceEntityId(id, occurrence);
      const outcome = core.mutateWithActivity(
        ctx,
        {
          action: 'update',
          entityType: EVENT_OCCURRENCE_TYPE,
          entityId,
          summary: 'Ocorrência alterada',
          snapshot: () => eventOccurrenceUndo.snapshot(db, ctx.userId, entityId),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertBaseRevision(row, baseRevision);
          const result = writeOccurrenceThis(db, ctx, row, patch, occurrence);
          reminders.clearPendingForItem(ctx, 'event', id);
          return result;
        },
      );
      return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
    }

    const outcome = core.mutateWithActivity(
      ctx,
      { action: 'update', entityType: 'event', entityId: id, summary: 'Evento alterado' },
      () => {
        const row = findEventRow(db, ctx.userId, id);
        assertBaseRevision(row, baseRevision);
        const now = ctx.now();
        const values = updateValues(db, ctx.userId, now, row, patch);
        const revision = row.revision + 1;
        db.update(events)
          .set({ ...values, revision, ...touch(now) })
          .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
          .run();
        // Editar o evento apaga as pendentes futuras na mesma transação (2.11).
        reminders.clearPendingForItem(ctx, 'event', id);
        return { eventId: id, revision, split: null };
      },
    );
    return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
  }

  return {
    list(ctx, query) {
      const { from, to } = query;
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
        throw new ValidationError('Intervalo da consulta inválido.');
      }
      if (query.calendarId !== undefined) {
        findCalendarRow(db, ctx.userId, query.calendarId);
      }
      const now = ctx.now();
      const kept: EventRow[] = [];
      let cursor = query.cursor;
      let lastScanned: EventRow | undefined;
      let more = true;
      // Séries já terminadas são descartadas depois da leitura (REV-2-12); para a página não
      // encolher, a varredura continua até juntar `limit + 1` linhas vivas ou acabar a faixa.
      for (let round = 0; round < LIST_SCAN_ROUNDS; round += 1) {
        const rows = db
          .select()
          .from(events)
          .where(
            and(
              scoped(events, ctx.userId),
              query.calendarId === undefined ? undefined : eq(events.calendarId, query.calendarId),
              // Faixa: a série precisa começar antes do fim da janela; o evento único
              // também precisa terminar depois do início dela.
              lt(events.startAt, to),
              or(isNotNull(events.rrule), gt(events.endAt, from)),
              afterKeyCursor(events.startAt, events.id, cursor, 'asc'),
            ),
          )
          .orderBy(asc(events.startAt), asc(events.id))
          .limit(query.limit + 1)
          .all();
        more = rows.length > query.limit;
        lastScanned = rows.at(-1);
        for (const row of rows) {
          if (seriesReachesFrom(row, from, now)) {
            kept.push(row);
          }
        }
        if (!more || lastScanned === undefined || kept.length > query.limit) {
          break;
        }
        cursor = encodeCursor({ createdAt: lastScanned.startAt, id: lastScanned.id });
      }
      // Teto de rodadas atingido sem encher a página: devolve o que há e continua da última
      // linha lida, para nenhum item ficar inalcançável.
      if (more && lastScanned !== undefined && kept.length <= query.limit) {
        return {
          items: kept.map(toEventSummary),
          nextCursor: encodeCursor({ createdAt: lastScanned.startAt, id: lastScanned.id }),
        };
      }
      return toKeyPage(kept, query.limit, (row) => row.startAt, toEventSummary);
    },

    get(ctx, id, options) {
      return detailOf(ctx, id, options);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'event', entityId: id, summary: 'Evento criado' },
        () => {
          const now = ctx.now();
          const values = createValues(db, ctx.userId, now, input);
          db.insert(events)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              revision: 1,
              origin: 'local',
              ...values,
            })
            .run();
          return toEventDetail(findEventRow(db, ctx.userId, id), []);
        },
      );
    },

    update(ctx, id, input) {
      return writeUpdate(
        ctx,
        id,
        input.baseRevision,
        input.scope,
        input.occurrence,
        updatePatch(input),
        false,
      );
    },

    move(ctx, id, input) {
      return writeUpdate(
        ctx,
        id,
        input.baseRevision,
        input.scope,
        input.occurrence,
        movePatch(input),
        true,
      );
    },

    delete(ctx, id, query) {
      const current = findEventRow(db, ctx.userId, id);
      const scope: EventScope = current.rrule === null ? 'all' : query.scope;

      if (scope === 'this') {
        const occurrence = requireOccurrence(query.occurrence);
        return core.mutate(
          ctx,
          { action: 'update', entityType: 'event', entityId: id, summary: 'Ocorrência cancelada' },
          () => {
            const row = findEventRow(db, ctx.userId, id);
            const result = cancelOccurrenceThis(db, ctx, row, occurrence);
            reminders.clearPendingForItem(ctx, 'event', id);
            return result;
          },
        );
      }

      if (scope === 'following') {
        const occurrence = requireOccurrence(query.occurrence);
        const newEventId = newId();
        const entityId = seriesEntityId(id, newEventId, occurrence);
        return core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: EVENT_SERIES_TYPE,
            entityId,
            summary: 'Ocorrências excluídas',
            snapshot: () => eventSeriesUndo.snapshot(db, ctx.userId, entityId),
          },
          () => {
            const row = findEventRow(db, ctx.userId, id);
            const result = splitSeriesForDelete(db, ctx, row, occurrence, newEventId);
            reminders.clearPendingForItem(ctx, 'event', id);
            reminders.clearPendingForItem(ctx, 'event', newEventId);
            return result;
          },
        );
      }

      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: EVENT_DELETE_TYPE,
          entityId: id,
          summary: 'Evento excluído',
          snapshot: () => eventDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          const result = deleteWholeSeries(db, core, ctx, row);
          // Apagar o item apaga as pendentes na mesma transação (2.11).
          reminders.clearPendingForItem(ctx, 'event', id);
          return result;
        },
      );
    },

    duplicate(ctx, id, input) {
      const newEventId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'event',
          entityId: newEventId,
          summary: 'Evento duplicado',
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          const occurrence = effectiveOccurrence(db, row, input.occurrence, ctx.now());
          if (occurrence === null) {
            throw new ValidationError('A ocorrência está cancelada.');
          }
          const zone = resolveTimeZone(row.timeZone);
          const now = ctx.now();
          db.insert(events)
            .values({
              id: newEventId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              calendarId: row.calendarId,
              title: row.title,
              description: row.description,
              location: row.location,
              linkUrl: row.linkUrl,
              allDay: occurrence.allDay,
              startAt: occurrence.startAt,
              endAt: occurrence.endAt,
              startDate: occurrence.allDay ? formatDay(occurrence.startAt, zone) : null,
              endDate: occurrence.allDay ? formatDay(occurrence.endAt - 1, zone) : null,
              timeZone: row.timeZone,
              travelMinutes: row.travelMinutes,
              // "Duplicar este" nasce evento único (4.3).
              rrule: null,
              reminderMinutes: row.reminderMinutes === null ? null : [...row.reminderMinutes],
              pageId: row.pageId,
              status: row.status,
              revision: 1,
              origin: 'local',
            })
            .run();
          return toEventDetail(findEventRow(db, ctx.userId, newEventId), []);
        },
      );
    },

    setReminders(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'event', entityId: id, summary: 'Lembretes do evento' },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          const minutes = normalizeReminderMinutes(input.minutes);
          const revision = row.revision + 1;
          db.update(events)
            .set({
              reminderMinutes: minutes.length === 0 ? null : minutes,
              revision,
              ...touch(ctx.now()),
            })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
            .run();
          // A lista de offsets mudou: as pendentes antigas saem e o job gera as novas (2.11).
          reminders.clearPendingForItem(ctx, 'event', id);
          return detailOf(ctx, id);
        },
      );
    },

    linkPage(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'event', entityId: id, summary: 'Nota do evento' },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          if (input.pageId !== null) {
            assertLivePage(db, ctx.userId, input.pageId);
          }
          const revision = row.revision + 1;
          db.update(events)
            .set({ pageId: input.pageId, revision, ...touch(ctx.now()) })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
            .run();
          return detailOf(ctx, id);
        },
      );
    },
  };
}
