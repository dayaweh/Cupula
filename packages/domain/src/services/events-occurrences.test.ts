import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import type { EventCreateInput } from '@cupula/contracts';
import { eventExceptions, events, newId } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, expandSeries, parseAndCanonicalize } from '../recurrence.ts';
import type { Occurrence, SeriesException } from '../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import {
  EVENT_DELETE_TYPE,
  EVENT_SERIES_TYPE,
  eventDeleteUndo,
  eventSeriesUndo,
} from './events-occurrences.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';

/**
 * `EventsService`, parte 2 (contrato da fase 2, tarefa B2 e seções 2.1, 2.9, 2.10, 4.3 e
 * 6.7): escopos "só este", "este e os próximos" e "todos", ocorrência validada contra a
 * regra (S9), divisão de série com `splitRule` (S8) e os desfazeres `event_series` e
 * `event_delete`.
 */

const TZ = 'America/Sao_Paulo';
const NOVEMBER = {
  from: zonedDateTimeToInstant('2026-11-01', '00:00', TZ),
  to: zonedDateTimeToInstant('2027-01-01', '00:00', TZ),
};

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let calendars: CalendarsService;
let service: EventsService;
let activity: ActivityService;
let calendarId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-ocorrencias-teste')),
    filesKey: Buffer.alloc(32, 9),
    dbKey: Buffer.alloc(32, 10),
    logger: silentLogger,
    now: env.clock.now,
  });
  core.registry.registerUndoHandler(eventSeriesUndo);
  core.registry.registerUndoHandler(eventDeleteUndo);
  calendars = createCalendarsService(core);
  service = createEventsService(core);
  activity = createActivityService(core);
  calendarId = calendars.ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

function at(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TZ);
}

function baseInput(title: string, rule: string, startDay = '2026-11-16'): EventCreateInput {
  return {
    calendarId,
    title,
    allDay: false,
    startAt: at(startDay, '09:00'),
    endAt: at(startDay, '10:00'),
    timeZone: TZ,
    rrule: rule,
  };
}

function expand(eventId: string): Occurrence[] {
  const row = handle.db.select().from(events).where(eq(events.id, eventId)).get();
  if (row === undefined) {
    throw new Error('o evento deveria existir');
  }
  const exceptions: SeriesException[] = service.get(ctx, eventId).exceptions.map((exception) => ({
    recurrenceAt: exception.recurrenceAt,
    kind: exception.kind,
    startAt: exception.startAt,
    endAt: exception.endAt,
    allDay: exception.allDay,
  }));
  return expandSeries(
    {
      startAt: row.startAt,
      endAt: row.endAt,
      allDay: row.allDay,
      timeZone: row.timeZone,
      rrule: row.rrule,
      exceptions,
    },
    NOVEMBER,
    defaultRecurrenceLimits(env.clock.now()),
  );
}

function startsAt(occurrences: readonly Occurrence[]): number[] {
  return occurrences.map((occurrence) => occurrence.startAt);
}

describe('escopo "só este"', () => {
  it('altera uma ocorrência, mantém a série e mescla edições na mesma linha', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=DAILY;COUNT=5'));
    const occurrence = at('2026-11-18', '09:00');

    const result = service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      title: 'Só hoje',
    });
    expect(result).toEqual({ eventId: event.id, revision: 2, split: null });

    const detail = service.get(ctx, event.id);
    expect(detail.title).toBe('Série');
    expect(detail.revision).toBe(2);
    expect(detail.exceptions).toHaveLength(1);
    expect(detail.exceptions[0]).toMatchObject({
      recurrenceAt: occurrence,
      kind: 'override',
      title: 'Só hoje',
      startAt: null,
      endAt: null,
    });

    // Segunda edição na mesma ocorrência não cria outra exceção: o título fica e o
    // horário novo entra.
    const newStart = at('2026-11-18', '10:00');
    const newEnd = at('2026-11-18', '11:00');
    service.update(ctx, event.id, {
      baseRevision: 2,
      scope: 'this',
      occurrence,
      startAt: newStart,
      endAt: newEnd,
    });
    const merged = service.get(ctx, event.id);
    expect(merged.exceptions).toHaveLength(1);
    expect(merged.exceptions[0]).toMatchObject({
      kind: 'override',
      title: 'Só hoje',
      startAt: newStart,
      endAt: newEnd,
    });

    const occurrences = expand(event.id);
    expect(occurrences).toHaveLength(5);
    expect(startsAt(occurrences)).toEqual([
      at('2026-11-16', '09:00'),
      at('2026-11-17', '09:00'),
      newStart,
      at('2026-11-19', '09:00'),
      at('2026-11-20', '09:00'),
    ]);
  });

  it('cancela só uma ocorrência e aceita a chave original mesmo depois de movida', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=DAILY;COUNT=5'));
    const original = at('2026-11-18', '09:00');
    const moved = at('2026-11-18', '14:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: original,
      startAt: moved,
      endAt: moved + 60 * 60 * 1_000,
    });

    // A chave da ocorrência continua sendo o início da regra, não o horário novo.
    expect(() => service.delete(ctx, event.id, { scope: 'this', occurrence: moved })).toThrow(
      ValidationError,
    );
    service.delete(ctx, event.id, { scope: 'this', occurrence: original });

    const detail = service.get(ctx, event.id);
    expect(detail.exceptions[0]).toMatchObject({
      recurrenceAt: original,
      kind: 'cancelled',
      startAt: null,
      endAt: null,
      allDay: null,
      title: null,
      description: null,
      location: null,
      linkUrl: null,
      timeZone: null,
      travelMinutes: null,
      status: null,
    });
    expect(startsAt(expand(event.id))).toEqual([
      at('2026-11-16', '09:00'),
      at('2026-11-17', '09:00'),
      at('2026-11-19', '09:00'),
      at('2026-11-20', '09:00'),
    ]);
  });

  it('recusa campos que são da série no escopo de uma ocorrência', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=DAILY'));
    const occurrence = at('2026-11-18', '09:00');
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence,
        rrule: 'FREQ=WEEKLY',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence,
        reminderMinutes: [10],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence,
        startDate: '2026-11-18',
      }),
    ).toThrow(ValidationError);
    expect(service.get(ctx, event.id).exceptions).toEqual([]);
  });

  it('recusa a exceção acima do teto de 500 por série (6.4)', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=DAILY'));
    const now = env.clock.now();
    for (let index = 0; index < LIMITS.eventExceptions; index += 1) {
      handle.db
        .insert(eventExceptions)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          eventId: event.id,
          recurrenceAt: now + index,
          kind: 'cancelled',
        })
        .run();
    }
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence: at('2026-11-16', '09:00'),
        title: 'Excedente',
      }),
    ).toThrow(ConflictError);
  });
});

describe('S9: ocorrência fora da regra', () => {
  it('recusa "só este" e "este e os próximos" sem criar exceção nem série órfã', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=WEEKLY;BYDAY=MO'));
    const notAnOccurrence = at('2026-11-18', '09:00'); // quarta-feira
    const before = handle.db.select().from(events).all().length;

    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence: notAnOccurrence,
        title: 'Órfã',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.delete(ctx, event.id, { scope: 'this', occurrence: notAnOccurrence }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'following',
        occurrence: notAnOccurrence,
        title: 'Órfã',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.delete(ctx, event.id, { scope: 'following', occurrence: notAnOccurrence }),
    ).toThrow(ValidationError);

    expect(service.get(ctx, event.id).exceptions).toEqual([]);
    expect(handle.db.select().from(events).all()).toHaveLength(before);
    expect(service.get(ctx, event.id).rrule).toBe('FREQ=WEEKLY;BYDAY=MO');
  });
});

describe('S8: "este e os próximos" divide a série', () => {
  it('encerra a série velha, cria a nova, move as exceções e o desfazer volta tudo', () => {
    const rule = 'FREQ=WEEKLY;BYDAY=MO';
    const event = service.create(ctx, baseInput('Série', rule));
    const before = at('2026-11-23', '09:00');
    const cutoff = at('2026-11-30', '09:00');
    const after = at('2026-12-07', '09:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: before,
      title: 'Antes do corte',
    });
    service.update(ctx, event.id, {
      baseRevision: 2,
      scope: 'this',
      occurrence: after,
      title: 'Depois do corte',
    });

    const result = service.update(ctx, event.id, {
      baseRevision: 3,
      scope: 'following',
      occurrence: cutoff,
      title: 'Série nova',
    });
    expect(result.split).not.toBeNull();
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }
    expect(result.split.oldEventId).toBe(event.id);
    expect(result.eventId).toBe(result.split.newEventId);

    const oldSeries = service.get(ctx, event.id);
    const newSeries = service.get(ctx, result.split.newEventId);
    expect(oldSeries.title).toBe('Série');
    expect(oldSeries.rrule).toContain('UNTIL=');
    expect(oldSeries.revision).toBe(4);
    expect(newSeries).toMatchObject({
      title: 'Série nova',
      startAt: cutoff,
      rrule: parseAndCanonicalize(rule, defaultRecurrenceLimits(env.clock.now())),
      revision: 1,
    });
    expect(oldSeries.exceptions.map((exception) => exception.title)).toEqual(['Antes do corte']);
    expect(newSeries.exceptions.map((exception) => exception.title)).toEqual(['Depois do corte']);

    // Nenhuma ocorrência do corte em diante fica na série velha.
    expect(startsAt(expand(event.id))).toEqual([at('2026-11-16', '09:00'), before]);
    expect(startsAt(expand(result.split.newEventId))).toEqual([
      cutoff,
      after,
      at('2026-12-14', '09:00'),
      at('2026-12-21', '09:00'),
      at('2026-12-28', '09:00'),
    ]);

    // Desfazer: o `UNTIL` antigo volta, a série nova desaparece e a exceção volta.
    const entry = activity.list(ctx, { limit: 50, entityType: EVENT_SERIES_TYPE }).items.at(0);
    if (entry === undefined) {
      throw new Error('a divisão deveria estar no histórico');
    }
    activity.undo(ctx, entry.id);

    expect(service.get(ctx, event.id).rrule).toBe(
      parseAndCanonicalize(rule, defaultRecurrenceLimits(env.clock.now())),
    );
    const resurrected = handle.db
      .select()
      .from(events)
      .where(eq(events.id, result.split.newEventId))
      .get();
    expect(resurrected?.deletedAt).not.toBeNull();
    const movedBack = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.recurrenceAt, after))
      .get();
    expect(movedBack).toMatchObject({ eventId: event.id, deletedAt: null });
    expect(startsAt(expand(event.id))).toEqual([
      at('2026-11-16', '09:00'),
      before,
      cutoff,
      after,
      at('2026-12-14', '09:00'),
      at('2026-12-21', '09:00'),
      at('2026-12-28', '09:00'),
    ]);
  });

  it('recalcula COUNT com o início da série (SplitAnchor) e herda UNTIL', () => {
    const event = service.create(ctx, baseInput('Diária', 'FREQ=DAILY;COUNT=6'));
    const cutoff = at('2026-11-18', '09:00');
    const result = service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: cutoff,
      location: 'Sala 2',
    });
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }

    const oldSeries = service.get(ctx, event.id);
    const newSeries = service.get(ctx, result.split.newEventId);
    // A série velha perde COUNT e ganha UNTIL no instante anterior ao corte.
    expect(oldSeries.rrule).toMatch(/^FREQ=DAILY;UNTIL=\d{8}T\d{6}Z$/);
    expect(oldSeries.rrule).not.toContain('COUNT');
    // A nova mantém 4 ocorrências: 6 no total menos as 2 anteriores ao corte.
    expect(newSeries.rrule).toBe('FREQ=DAILY;COUNT=4');

    expect(startsAt(expand(event.id))).toEqual([
      at('2026-11-16', '09:00'),
      at('2026-11-17', '09:00'),
    ]);
    expect(startsAt(expand(result.split.newEventId))).toEqual([
      cutoff,
      at('2026-11-19', '09:00'),
      at('2026-11-20', '09:00'),
      at('2026-11-21', '09:00'),
    ]);

    // Corte depois do fim da série é `400`, sem série nova.
    const beyond = at('2026-11-30', '09:00');
    const count = handle.db.select().from(events).all().length;
    const oldRevision = service.get(ctx, event.id).revision;
    expect(() =>
      service.update(ctx, event.id, {
        baseRevision: oldRevision,
        scope: 'following',
        occurrence: beyond,
        location: 'Fora do fim',
      }),
    ).toThrow(ValidationError);
    expect(handle.db.select().from(events).all()).toHaveLength(count);
  });

  it('divide uma série de dia inteiro mantendo as datas locais', () => {
    const event = service.create(ctx, {
      calendarId,
      title: 'Semana de foco',
      allDay: true,
      startDate: '2026-11-16',
      endDate: '2026-11-16',
      timeZone: TZ,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });
    const result = service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: dayStartMs('2026-11-30', TZ),
      title: 'Foco novo',
    });
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }
    expect(service.get(ctx, result.split.newEventId)).toMatchObject({
      allDay: true,
      startDate: '2026-11-30',
      endDate: '2026-11-30',
      startAt: dayStartMs('2026-11-30', TZ),
      endAt: dayStartMs('2026-12-01', TZ),
    });
  });
});

describe('exclusão por escopo', () => {
  it('"este e os próximos" encerra a série, apaga as exceções seguintes e o desfazer volta', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=WEEKLY;BYDAY=MO'));
    const cutoff = at('2026-11-30', '09:00');
    const later = at('2026-12-07', '09:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: later,
      title: 'Mais tarde',
    });

    const result = service.delete(ctx, event.id, { scope: 'following', occurrence: cutoff });
    if (result.split === null) {
      throw new Error('a exclusão dos próximos deveria dividir a série');
    }
    const oldSeries = service.get(ctx, event.id);
    expect(oldSeries.rrule).toContain('UNTIL=');
    const deletedPart = handle.db
      .select()
      .from(events)
      .where(eq(events.id, result.split.newEventId))
      .get();
    expect(deletedPart?.deletedAt).not.toBeNull();
    expect(oldSeries.exceptions).toEqual([]);
    const droppedException = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.recurrenceAt, later))
      .get();
    expect(droppedException?.deletedAt).not.toBeNull();
    expect(startsAt(expand(event.id))).toEqual([
      at('2026-11-16', '09:00'),
      at('2026-11-23', '09:00'),
    ]);

    const entry = activity.list(ctx, { limit: 50, entityType: EVENT_SERIES_TYPE }).items.at(0);
    if (entry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    activity.undo(ctx, entry.id);

    expect(service.get(ctx, event.id).rrule).toBe('FREQ=WEEKLY;BYDAY=MO');
    expect(service.get(ctx, event.id).exceptions.map((exception) => exception.title)).toEqual([
      'Mais tarde',
    ]);
    expect(startsAt(expand(event.id))).toContain(later);
  });

  it('a série inteira cai com as exceções e o desfazer restaura as duas (event_delete)', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=DAILY;COUNT=3'));
    const occurrence = at('2026-11-17', '09:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      title: 'Única alterada',
    });

    service.delete(ctx, event.id, { scope: 'all' });
    expect(() => service.get(ctx, event.id)).toThrow(NotFoundError);
    expect(
      handle.db.select().from(events).where(eq(events.id, event.id)).get()?.deletedAt,
    ).not.toBeNull();
    expect(
      handle.db
        .select()
        .from(eventExceptions)
        .all()
        .every((row) => row.deletedAt !== null),
    ).toBe(true);

    const entry = activity.list(ctx, { limit: 50, entityType: EVENT_DELETE_TYPE }).items.at(0);
    if (entry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    activity.undo(ctx, entry.id);

    const restored = service.get(ctx, event.id);
    expect(restored.exceptions.map((exception) => exception.title)).toEqual(['Única alterada']);
    expect(
      handle.db
        .select()
        .from(eventExceptions)
        .all()
        .every((row) => row.deletedAt === null),
    ).toBe(true);
    expect(startsAt(expand(event.id))).toHaveLength(3);
  });

  it('em evento único o escopo de ocorrência é ignorado e altera a série', () => {
    const event = service.create(ctx, {
      calendarId,
      title: 'Consulta',
      allDay: false,
      startAt: at('2026-11-20', '09:00'),
      endAt: at('2026-11-20', '10:00'),
      timeZone: TZ,
    });
    const result = service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: at('2026-11-20', '09:00'),
      title: 'Consulta médica',
    });
    expect(result).toEqual({ eventId: event.id, revision: 2, split: null });
    expect(service.get(ctx, event.id).title).toBe('Consulta médica');
    expect(handle.db.select().from(events).all()).toHaveLength(1);

    // Em evento único, apagar "só este" apaga o evento: não existe outra ocorrência.
    service.delete(ctx, event.id, { scope: 'this', occurrence: at('2026-11-20', '09:00') });
    expect(() => service.get(ctx, event.id)).toThrow(NotFoundError);
  });
});

describe('desfazer e busca (REV-2-03 e REV-2-14)', () => {
  /** Ids que a busca global devolve para o texto (o índice vive no mesmo banco). */
  function searchIds(query: string): string[] {
    return env.vault.services.search
      .query(ctx, { q: query, limit: 20 })
      .items.map((hit) => hit.entityId);
  }

  function lastEntry(type: string) {
    const entry = activity.list(ctx, { limit: 50, entityType: type }).items.at(0);
    if (entry === undefined) {
      throw new Error(`a entrada ${type} deveria estar no histórico`);
    }
    return entry;
  }

  it('desfazer a exclusão devolve o evento à busca global', () => {
    const event = service.create(ctx, {
      calendarId,
      title: 'Dentista',
      allDay: false,
      startAt: at('2026-11-20', '09:00'),
      endAt: at('2026-11-20', '10:00'),
      timeZone: TZ,
    });
    expect(searchIds('Dentista')).toContain(event.id);

    service.delete(ctx, event.id, { scope: 'all' });
    expect(searchIds('Dentista')).not.toContain(event.id);

    activity.undo(ctx, lastEntry(EVENT_DELETE_TYPE).id);
    expect(searchIds('Dentista')).toContain(event.id);
  });

  it('retrato da divisão lista as exceções movidas e o desfazer tira a série nova da busca', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=WEEKLY;BYDAY=MO'));
    const cutoff = at('2026-11-30', '09:00');
    const later = at('2026-12-07', '09:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: later,
      title: 'Mais tarde',
    });
    const movedRow = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.recurrenceAt, later))
      .get();
    if (movedRow === undefined) {
      throw new Error('a exceção deveria existir');
    }

    const result = service.update(ctx, event.id, {
      baseRevision: 2,
      scope: 'following',
      occurrence: cutoff,
      title: 'Série nova',
    });
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }
    const entry = lastEntry(EVENT_SERIES_TYPE);
    // O retrato tirado **antes** da divisão já conhece a exceção que vai mudar de série.
    expect(entry.before?.movedExceptionIds).toEqual([movedRow.id]);
    expect(entry.after?.movedExceptionIds).toEqual([movedRow.id]);
    expect(searchIds('Série nova')).toContain(result.split.newEventId);

    activity.undo(ctx, entry.id);
    expect(searchIds('Série nova')).not.toContain(result.split.newEventId);
    expect(searchIds('Série')).toContain(event.id);
    expect(service.get(ctx, event.id).exceptions.map((exception) => exception.title)).toEqual([
      'Mais tarde',
    ]);
  });

  it('desfazer a divisão depois de editar a série nova responde 409 e preserva a edição (SEG-2-05)', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=WEEKLY;BYDAY=MO'));
    const cutoff = at('2026-11-30', '09:00');
    const result = service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: cutoff,
      title: 'Série nova',
    });
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }
    const newEventId = result.split.newEventId;
    service.update(ctx, newEventId, {
      baseRevision: 1,
      title: 'Editada depois',
      location: 'Sala nova',
    });

    const entry = lastEntry(EVENT_SERIES_TYPE);
    expect(entry.before?.oldRevision).toBe(1);
    expect(entry.after?.newRevision).toBe(1);
    // A revisão da série nova mudou: o retrato atual não é mais o que a ação deixou.
    expect(() => activity.undo(ctx, entry.id)).toThrow(ConflictError);

    const kept = service.get(ctx, newEventId);
    expect(kept).toMatchObject({ title: 'Editada depois', location: 'Sala nova' });
    expect(handle.db.select().from(events).where(eq(events.id, newEventId)).get()?.deletedAt).toBe(
      null,
    );
    expect(service.get(ctx, event.id).rrule).toContain('UNTIL=');
  });

  it('o desfazer religa só as exceções do retrato, não qualquer exceção da série nova', () => {
    const event = service.create(ctx, baseInput('Série', 'FREQ=WEEKLY;BYDAY=MO'));
    const cutoff = at('2026-11-30', '09:00');
    const moved = at('2026-12-07', '09:00');
    const alreadyGone = at('2026-12-14', '09:00');
    service.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: moved,
      title: 'Movida',
    });
    service.update(ctx, event.id, {
      baseRevision: 2,
      scope: 'this',
      occurrence: alreadyGone,
      title: 'Já apagada',
    });
    const goneRow = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.recurrenceAt, alreadyGone))
      .get();
    if (goneRow === undefined) {
      throw new Error('a exceção deveria existir');
    }
    // Exceção cancelada antes da divisão: a divisão não a leva e o desfazer não a ressuscita.
    handle.db
      .update(eventExceptions)
      .set({ deletedAt: env.clock.now() })
      .where(eq(eventExceptions.id, goneRow.id))
      .run();

    const result = service.update(ctx, event.id, {
      baseRevision: 3,
      scope: 'following',
      occurrence: cutoff,
      title: 'Nova',
    });
    if (result.split === null) {
      throw new Error('a divisão deveria devolver as duas séries');
    }
    const entry = lastEntry(EVENT_SERIES_TYPE);
    expect(entry.before?.movedExceptionIds).not.toContain(goneRow.id);

    activity.undo(ctx, entry.id);
    const afterUndo = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.id, goneRow.id))
      .get();
    expect(afterUndo).toMatchObject({ eventId: event.id });
    expect(afterUndo?.deletedAt).not.toBeNull();
  });
});
