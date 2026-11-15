import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { CALENDAR_PALETTES } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta, CalendarPalette } from '@cupula/contracts';
import { calendars, eventExceptions, events, scoped } from '@cupula/db';
import type {
  CalendarEvent as EventRow,
  CupulaDatabase,
  EventException as EventExceptionRow,
} from '@cupula/db';
import { resolveTimeZone } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import type { Ctx } from '../../ctx.ts';
import { defaultRecurrenceLimits, expandSeries } from '../../recurrence.ts';
import type { Occurrence, SeriesException, SeriesInput } from '../../recurrence.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de eventos do feed (contrato da fase 2, seções 2.1, 2.6, 2.7, 2.10 e 5.1).
 *
 * A série mora em `events` e a ocorrência só existe na leitura: este provedor carrega as
 * séries que passam pela janela e as exceções vivas delas em duas consultas, expande cada
 * série com `expandSeries` e devolve uma ocorrência por instância. O que a exceção altera
 * (início, fim, dia inteiro, título, local, link, fuso, deslocamento, estado) é aplicado
 * sobre a ocorrência; o que ela não altera herda da série, como manda a 3.1.
 *
 * Evento `cancelled` não aparece na grade, nem a ocorrência cuja exceção está cancelada.
 */

/**
 * Teto de séries lidas por consulta. A janela é de 62 dias e o orçamento, 400 itens; o teto
 * existe para uma conta com milhares de eventos não transformar a leitura numa varredura sem
 * fim (6.4).
 */
const EVENT_SCAN_LIMIT = 1_000;

/** Paleta de reserva: calendário vivo sempre tem uma, mas o feed nunca cai por falta dela. */
const FALLBACK_PALETTE: CalendarPalette = 'blue';

function paletteByCalendar(db: CupulaDatabase, userId: string): Map<string, CalendarPalette> {
  const rows = db
    .select({ id: calendars.id, palette: calendars.palette })
    .from(calendars)
    .where(scoped(calendars, userId))
    .all();
  return new Map(rows.map((row) => [row.id, row.palette]));
}

/** Exceções vivas das séries da janela, em uma consulta só (sem N+1 por evento). */
function exceptionsByEvent(
  db: CupulaDatabase,
  userId: string,
  eventIds: readonly string[],
): Map<string, EventExceptionRow[]> {
  const result = new Map<string, EventExceptionRow[]>();
  if (eventIds.length === 0) {
    return result;
  }
  const rows = db
    .select()
    .from(eventExceptions)
    .where(
      and(
        eq(eventExceptions.userId, userId),
        inArray(eventExceptions.eventId, [...eventIds]),
        isNull(eventExceptions.deletedAt),
      ),
    )
    .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
    .all();
  for (const row of rows) {
    const list = result.get(row.eventId);
    if (list === undefined) {
      result.set(row.eventId, [row]);
    } else {
      list.push(row);
    }
  }
  return result;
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

function seriesOf(row: EventRow, exceptions: readonly SeriesException[]): SeriesInput {
  return {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
    exceptions,
  };
}

function occurrenceItem(
  row: EventRow,
  occurrence: Occurrence,
  exception: EventExceptionRow | undefined,
  palettes: ReadonlyMap<string, CalendarPalette>,
): AgendaOccurrence {
  const travelMinutes = exception?.travelMinutes ?? row.travelMinutes;
  const meta: AgendaOccurrenceMeta = {
    eventId: row.id,
    calendarId: row.calendarId,
    link: exception?.linkUrl ?? row.linkUrl,
  };
  if (row.pageId !== null) {
    meta.pageId = row.pageId;
  }
  if (travelMinutes !== null) {
    meta.travelMinutes = travelMinutes;
  }
  return {
    kind: 'event',
    id: row.id,
    occurrenceAt: occurrence.recurrenceAt,
    title: exception?.title ?? row.title,
    start: occurrence.startAt,
    end: occurrence.endAt,
    allDay: occurrence.allDay,
    timeZone: resolveTimeZone(exception?.timeZone ?? row.timeZone),
    palette: palettes.get(row.calendarId) ?? FALLBACK_PALETTE,
    icon: 'calendar-days',
    sourceId: row.calendarId,
    // Evento tem tela própria (`/calendario?evento=…`), então todo item é navegável (2.14).
    navigable: true,
    meta,
  };
}

export function createEventsProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'events',
    label: 'Eventos',
    // O evento carrega a paleta do calendário dele; a fonte aceita as oito (2.3).
    palettes: CALENDAR_PALETTES,
    icon: 'calendar-days',

    expand(ctx: Ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      // Um item além do orçamento é a sonda de truncamento (ver `AgendaBudget`).
      const cap = budget.limit + 1;
      // Mesma faixa de `EventsService.list`: a série começa antes do fim da janela e, quando
      // é única, precisa terminar depois do início dela. Série que começou antes da janela
      // entra pelo `start_at < to` e é expandida dentro do intervalo.
      const rows = db
        .select()
        .from(events)
        .where(
          and(
            scoped(events, ctx.userId),
            lt(events.startAt, range.to),
            or(isNotNull(events.rrule), gt(events.endAt, range.from)),
          ),
        )
        .orderBy(asc(events.startAt), asc(events.id))
        .limit(EVENT_SCAN_LIMIT)
        .all();
      if (rows.length === 0) {
        return [];
      }

      const exceptions = exceptionsByEvent(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      const palettes = paletteByCalendar(db, ctx.userId);
      const limits = defaultRecurrenceLimits(ctx.now());
      const items: AgendaOccurrence[] = [];

      for (const row of rows) {
        // Evento cancelado não ocupa a grade (3.1).
        if (row.status === 'cancelled') {
          continue;
        }
        const rowExceptions = exceptions.get(row.id) ?? [];
        const exceptionByKey = new Map(rowExceptions.map((entry) => [entry.recurrenceAt, entry]));
        const occurrences = expandSeries(
          seriesOf(row, rowExceptions.map(toSeriesException)),
          range,
          limits,
        );
        for (const occurrence of occurrences) {
          const exception = exceptionByKey.get(occurrence.recurrenceAt);
          if (exception !== undefined && exception.status === 'cancelled') {
            continue;
          }
          items.push(occurrenceItem(row, occurrence, exception, palettes));
        }
      }
      // O corte é depois da ordenação: a sonda `limit + 1` precisa ser o próximo item da
      // grade, não o próximo da varredura do banco.
      items.sort(compareAgendaOccurrences);
      return items.slice(0, cap);
    },
  };
}
