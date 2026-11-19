import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { AGENDA_LIMITS, CALENDAR_PALETTES } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta, CalendarPalette } from '@cupula/contracts';
import { calendars, eventExceptions, events, projects, scoped, tasks } from '@cupula/db';
import type {
  CalendarEvent as EventRow,
  CupulaDatabase,
  EventException as EventExceptionRow,
} from '@cupula/db';
import { resolveTimeZone } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import type { Ctx } from '../../ctx.ts';
import { ValidationError } from '../../errors.ts';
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
 *
 * Duas defesas de custo e de robustez (SEG-2-01 e SEG-2-02): a varredura é limitada ao
 * orçamento de itens por fonte e ao orçamento agregado de candidatos da consulta (o
 * `expandSeries` avança o `dtstart` por períodos inteiros até a janela, então série antiga
 * custa o mesmo que série recente). Linha com regra corrompida é **pulada** com `warn` (id,
 * nunca título ou regra) em vez de derrubar o feed.
 */

/**
 * Teto de séries lidas por consulta. Alinhado ao orçamento de itens por fonte (400): o corte
 * de itens não pode esconder uma varredura de milhares de séries (6.4 e SEG-2-01).
 */
const EVENT_SCAN_LIMIT = AGENDA_LIMITS.itemsPerSource;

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

interface BlockMeta {
  readonly status: 'open' | 'done';
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly projectPalette: CalendarPalette | null;
}

function blocksByTask(db: CupulaDatabase, taskIds: readonly string[]): Map<string, BlockMeta> {
  const result = new Map<string, BlockMeta>();
  if (taskIds.length === 0) {
    return result;
  }
  const rows = db
    .select({
      id: tasks.id,
      status: tasks.status,
      projectId: tasks.projectId,
      projectName: projects.name,
      projectPalette: projects.palette,
    })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(inArray(tasks.id, [...taskIds]))
    .all();
  for (const row of rows) {
    result.set(row.id, {
      status: row.status === 'done' ? 'done' : 'open',
      projectId: row.projectId,
      projectName: row.projectName,
      projectPalette: row.projectPalette,
    });
  }
  return result;
}

function occurrenceItem(
  row: EventRow,
  occurrence: Occurrence,
  exception: EventExceptionRow | undefined,
  palettes: ReadonlyMap<string, CalendarPalette>,
  block: BlockMeta | undefined,
): AgendaOccurrence {
  const travelMinutes = exception?.travelMinutes ?? row.travelMinutes;
  const meta: AgendaOccurrenceMeta = {
    eventId: row.id,
    calendarId: row.calendarId,
    link: exception?.linkUrl ?? row.linkUrl,
    // Fase 3 (5.2 e I12): a marca de espelhado do feed vem daqui, sem consulta extra.
    origin: row.origin,
  };
  if (row.pageId !== null) {
    meta.pageId = row.pageId;
  }
  if (travelMinutes !== null) {
    meta.travelMinutes = travelMinutes;
  }
  if (row.taskId !== null && block !== undefined) {
    meta.taskId = row.taskId;
    meta.status = block.status;
    if (block.projectId !== null && block.projectName !== null && block.projectPalette !== null) {
      meta.projectId = block.projectId;
      meta.projectName = block.projectName;
      meta.projectPalette = block.projectPalette;
    }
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
      const blocks = blocksByTask(
        db,
        rows.flatMap((row) => (row.taskId === null ? [] : [row.taskId])),
      );
      const limits = defaultRecurrenceLimits(ctx.now());
      const items: AgendaOccurrence[] = [];
      let skipped = 0;
      let skippedId: string | null = null;

      for (const row of rows) {
        // Orçamento agregado de candidatos (SEG-2-01): a fatia desta fonte acabou, então o
        // que resta da varredura é corte de trabalho — o serviço marca `truncated`.
        if (budget.work.exhausted) {
          break;
        }
        // Orçamento de trabalho (SEG-2-01): as séries vêm ordenadas por início e nenhuma
        // ocorrência começa antes do início da própria série. Quando já há `cap` itens que
        // começam **antes** do início desta série, nada daqui em diante entra na página.
        if (items.length >= cap) {
          let earlier = 0;
          for (const item of items) {
            if (item.start < row.startAt) {
              earlier += 1;
            }
          }
          if (earlier >= cap) {
            break;
          }
        }
        // Evento cancelado não ocupa a grade (3.1).
        if (row.status === 'cancelled') {
          continue;
        }
        const rowExceptions = exceptions.get(row.id) ?? [];
        const exceptionByKey = new Map(rowExceptions.map((entry) => [entry.recurrenceAt, entry]));
        let occurrences: Occurrence[];
        try {
          occurrences = expandSeries(
            seriesOf(row, rowExceptions.map(toSeriesException)),
            range,
            limits,
            budget.work,
          );
        } catch (error) {
          // Regra corrompida (banco restaurado, importação futura, `UNTIL` fora da gramática)
          // não derruba o feed inteiro: a linha é pulada e o log leva só o id (SEG-2-02).
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          skipped += 1;
          skippedId ??= row.id;
          continue;
        }
        for (const occurrence of occurrences) {
          const exception = exceptionByKey.get(occurrence.recurrenceAt);
          if (exception !== undefined && exception.status === 'cancelled') {
            continue;
          }
          items.push(
            occurrenceItem(
              row,
              occurrence,
              exception,
              palettes,
              row.taskId === null ? undefined : blocks.get(row.taskId),
            ),
          );
        }
      }
      if (skipped > 0) {
        core.logger.warn('Série de evento com regra inválida ignorada no feed.', {
          provider: 'events',
          skipped,
          ...(skippedId === null ? {} : { eventId: skippedId }),
        });
      }
      // O corte é depois da ordenação: a sonda `limit + 1` precisa ser o próximo item da
      // grade, não o próximo da varredura do banco.
      items.sort(compareAgendaOccurrences);
      return items.slice(0, cap);
    },
  };
}
