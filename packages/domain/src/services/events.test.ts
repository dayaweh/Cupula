import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import type { EventCreateInput, EventListQuery, EventUpdateInput } from '@cupula/contracts';
import {
  calendars as calendarTableRef,
  eventPeople,
  events,
  newId,
  pages,
  people,
  personInteractions,
  personNameKey,
  projectStatuses,
  projects,
  tagNameKey,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, parseAndCanonicalize } from '../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { eventDeleteUndo, eventSeriesUndo } from './events-occurrences.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

const TZ = 'America/Sao_Paulo';
const RANGE: EventListQuery = {
  from: zonedDateTimeToInstant('2026-11-01', '00:00', TZ),
  to: zonedDateTimeToInstant('2026-12-01', '00:00', TZ),
  limit: 50,
};

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let calendars: CalendarsService;
let service: EventsService;
let tasks: TasksService;
let cupolas: CupolasService;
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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-eventos-teste')),
    filesKey: Buffer.alloc(32, 3),
    dbKey: Buffer.alloc(32, 4),
    logger: silentLogger,
    now: env.clock.now,
  });
  core.registry.registerUndoHandler(eventSeriesUndo);
  core.registry.registerUndoHandler(eventDeleteUndo);
  calendars = createCalendarsService(core);
  service = createEventsService(core);
  tasks = createTasksService(core);
  cupolas = createCupolasService(core);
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

function timed(startAt: number, endAt: number, title = 'Reunião'): EventCreateInput {
  return {
    calendarId,
    title,
    allDay: false,
    startAt,
    endAt,
    timeZone: TZ,
  };
}

function otherUserCtx(userId: string): Ctx {
  return {
    userId,
    actor: { type: 'user', id: userId },
    requestId: 'req-outro',
    now: env.clock.now,
  };
}

describe('eventos: criação e leitura', () => {
  it('cria evento com horário e respeita a faixa na lista', () => {
    const startAt = at('2026-11-20', '09:00');
    const endAt = at('2026-11-20', '10:00');
    const created = service.create(ctx, {
      ...timed(startAt, endAt),
      description: 'Levar exames',
      location: 'Clínica',
      linkUrl: 'https://exemplo.test/sala',
      travelMinutes: 20,
    });

    expect(created).toMatchObject({
      calendarId,
      title: 'Reunião',
      allDay: false,
      startAt,
      endAt,
      startDate: null,
      endDate: null,
      timeZone: TZ,
      rrule: null,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      pageId: null,
      description: 'Levar exames',
      location: 'Clínica',
      linkUrl: 'https://exemplo.test/sala',
      travelMinutes: 20,
      reminderMinutes: null,
      exceptions: [],
    });

    const list = service.list(ctx, RANGE);
    expect(list.items.map((item) => item.id)).toEqual([created.id]);
    expect(list.nextCursor).toBeNull();

    expect(
      service.list(ctx, {
        from: at('2026-11-20', '10:01'),
        to: at('2026-12-01', '00:00'),
        limit: 50,
      }).items,
    ).toEqual([]);
    expect(
      service.list(ctx, {
        from: at('2026-11-01', '00:00'),
        to: at('2026-11-20', '08:59'),
        limit: 50,
      }).items,
    ).toEqual([]);
    expect(() => service.list(ctx, { from: 10, to: 5, limit: 10 })).toThrow(ValidationError);
    expect(() => service.get(ctx, newId())).toThrow(NotFoundError);
  });

  it('lista por calendário e pagina por cursor sem repetir nem sumir', () => {
    const first = service.create(ctx, timed(at('2026-11-10', '09:00'), at('2026-11-10', '10:00')));
    const second = service.create(ctx, timed(at('2026-11-12', '09:00'), at('2026-11-12', '10:00')));
    const third = service.create(ctx, timed(at('2026-11-14', '09:00'), at('2026-11-14', '10:00')));
    const other = calendars.create(ctx, { name: 'Trabalho', palette: 'amber' });
    service.create(ctx, {
      ...timed(at('2026-11-16', '09:00'), at('2026-11-16', '10:00')),
      calendarId: other.id,
    });

    const pageOne = service.list(ctx, { ...RANGE, calendarId, limit: 2 });
    expect(pageOne.items.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(pageOne.nextCursor).not.toBeNull();
    if (pageOne.nextCursor === null) {
      throw new Error('a primeira página deveria ter cursor');
    }
    const pageTwo = service.list(ctx, {
      ...RANGE,
      calendarId,
      limit: 2,
      cursor: pageOne.nextCursor,
    });
    expect(pageTwo.items.map((item) => item.id)).toEqual([third.id]);
    expect(pageTwo.nextCursor).toBeNull();

    expect(service.list(ctx, { ...RANGE, calendarId: other.id }).items).toHaveLength(1);
    expect(() => service.list(ctx, { ...RANGE, calendarId: newId() })).toThrow(NotFoundError);
  });

  it('não devolve série que terminou antes da janela, e a página não encolhe (REV-2-12)', () => {
    const ended = service.create(ctx, {
      ...timed(at('2026-01-05', '09:00'), at('2026-01-05', '10:00'), 'Série de janeiro'),
      rrule: 'FREQ=WEEKLY;COUNT=2',
    });
    const endedUntil = service.create(ctx, {
      ...timed(at('2026-02-02', '09:00'), at('2026-02-02', '10:00'), 'Série com UNTIL'),
      rrule: 'FREQ=WEEKLY;UNTIL=20260216T120000Z',
    });
    const live = service.create(ctx, {
      ...timed(at('2026-11-09', '09:00'), at('2026-11-09', '10:00'), 'Série viva'),
      rrule: 'FREQ=WEEKLY;COUNT=4',
    });

    const list = service.list(ctx, { ...RANGE, limit: 10 });
    expect(list.items.map((item) => item.id)).toEqual([live.id]);
    expect(list.items.map((item) => item.id)).not.toContain(ended.id);
    expect(list.items.map((item) => item.id)).not.toContain(endedUntil.id);

    const tiny = service.list(ctx, { ...RANGE, limit: 1 });
    expect(tiny.items.map((item) => item.id)).toEqual([live.id]);
    expect(tiny.nextCursor).toBeNull();
  });

  it('dia inteiro deriva os instantes da data local, com fim inclusivo (2.2)', () => {
    const created = service.create(ctx, {
      calendarId,
      title: 'Viagem',
      allDay: true,
      startDate: '2026-11-15',
      endDate: '2026-11-17',
      timeZone: TZ,
    });

    expect(created.startDate).toBe('2026-11-15');
    expect(created.endDate).toBe('2026-11-17');
    expect(created.startAt).toBe(dayStartMs('2026-11-15', TZ));
    expect(created.endAt).toBe(dayStartMs('2026-11-18', TZ));
    expect(created.startAt).toBeGreaterThan(dayStartMs('2026-11-14', TZ));
  });

  it('recusa dia inteiro com instantes e horário com datas, e duração acima de 365 dias', () => {
    expect(() =>
      service.create(ctx, {
        calendarId,
        title: 'Errado',
        allDay: true,
        startAt: at('2026-11-15', '00:00'),
        endAt: at('2026-11-16', '00:00'),
        timeZone: TZ,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        calendarId,
        title: 'Errado',
        allDay: false,
        startDate: '2026-11-15',
        endDate: '2026-11-16',
        timeZone: TZ,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        calendarId,
        title: 'Longo',
        allDay: true,
        startDate: '2026-01-01',
        endDate: '2027-01-02',
        timeZone: TZ,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, timed(at('2026-11-15', '10:00'), at('2026-11-15', '09:00'))),
    ).toThrow(ValidationError);
  });

  it('cria série com regra canônica e recusa regra, fuso e lembretes inválidos', () => {
    const input = 'FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=1';
    const created = service.create(ctx, {
      ...timed(at('2026-11-16', '09:00'), at('2026-11-16', '10:00')),
      rrule: input,
      reminderMinutes: [60, 10],
    });
    const expected = parseAndCanonicalize(input, defaultRecurrenceLimits(env.clock.now()));
    expect(created.rrule).toBe(expected);
    expect(created.rrule).not.toContain('RRULE:');
    const shuffled = service.create(ctx, {
      ...timed(at('2026-11-16', '11:00'), at('2026-11-16', '12:00')),
      rrule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE',
    });
    expect(shuffled.rrule).toBe(expected);
    expect(created.reminderMinutes).toEqual([10, 60]);

    for (const rrule of [
      'FREQ=MINUTELY',
      'FREQ=DAILY;COUNT=100000',
      'FREQ=DAILY;COUNT=2;UNTIL=20270101T000000Z',
      'FREQ=DAILY;UNTIL=19000101T000000Z',
    ]) {
      expect(() =>
        service.create(ctx, {
          ...timed(at('2026-11-16', '13:00'), at('2026-11-16', '14:00')),
          rrule,
        }),
      ).toThrow(ValidationError);
    }
    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-16', '13:00'), at('2026-11-16', '14:00')),
        timeZone: 'Foo/Bar',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-16', '13:00'), at('2026-11-16', '14:00')),
        reminderMinutes: [1, 2, 3, 4],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-16', '13:00'), at('2026-11-16', '14:00')),
        reminderMinutes: [LIMITS.eventReminderMinutes + 1],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-16', '13:00'), at('2026-11-16', '14:00')),
        linkUrl: 'javascript:alert(1)',
      }),
    ).toThrow(ValidationError);
  });

  it('altera a série inteira e troca entre dia inteiro e horário', () => {
    const created = service.create(
      ctx,
      timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
    );
    const input: EventUpdateInput = {
      baseRevision: 1,
      title: 'Reunião de equipe',
      status: 'tentative',
    };
    const result = service.update(ctx, created.id, input);
    expect(result).toEqual({ eventId: created.id, revision: 2, split: null });
    expect(service.get(ctx, created.id)).toMatchObject({
      title: 'Reunião de equipe',
      status: 'tentative',
      revision: 2,
    });

    service.update(ctx, created.id, {
      baseRevision: 2,
      allDay: true,
      startDate: '2026-11-20',
      endDate: '2026-11-21',
    });
    expect(service.get(ctx, created.id)).toMatchObject({
      allDay: true,
      startDate: '2026-11-20',
      endDate: '2026-11-21',
      startAt: dayStartMs('2026-11-20', TZ),
      endAt: dayStartMs('2026-11-22', TZ),
    });

    const startAt = at('2026-11-20', '14:00');
    const endAt = at('2026-11-20', '15:30');
    service.update(ctx, created.id, {
      baseRevision: 3,
      allDay: false,
      startAt,
      endAt,
    });
    expect(service.get(ctx, created.id)).toMatchObject({
      allDay: false,
      startAt,
      endAt,
      startDate: null,
      endDate: null,
    });

    expect(() =>
      service.update(ctx, created.id, { baseRevision: 4, startDate: '2026-11-21' }),
    ).toThrow(ValidationError);
  });

  it('move arrastando e redimensionando (inclusive dia inteiro)', () => {
    const created = service.create(
      ctx,
      timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
    );
    const start = at('2026-11-21', '11:00');
    const end = at('2026-11-21', '12:30');
    const moved = service.move(ctx, created.id, {
      baseRevision: 1,
      scope: 'all',
      start,
      end,
    });
    expect(moved.revision).toBe(2);
    expect(service.get(ctx, created.id)).toMatchObject({ startAt: start, endAt: end });

    const allDay = service.create(ctx, {
      calendarId,
      title: 'Feriado',
      allDay: true,
      startDate: '2026-11-15',
      endDate: '2026-11-15',
      timeZone: TZ,
    });
    service.move(ctx, allDay.id, {
      baseRevision: 1,
      scope: 'all',
      startDate: '2026-11-18',
      endDate: '2026-11-19',
    });
    expect(service.get(ctx, allDay.id)).toMatchObject({
      allDay: true,
      startDate: '2026-11-18',
      endDate: '2026-11-19',
    });

    expect(() =>
      service.move(ctx, allDay.id, {
        baseRevision: 2,
        scope: 'all',
        start: at('2026-11-20', '09:00'),
        end: at('2026-11-20', '10:00'),
      }),
    ).toThrow(ValidationError);
  });

  it('S7: duas escritas com a mesma revisão — a segunda recebe 409 e nada é sobrescrito', () => {
    const created = service.create(
      ctx,
      timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
    );
    service.update(ctx, created.id, { baseRevision: 1, title: 'Primeira aba' });
    let conflict: unknown;
    try {
      service.update(ctx, created.id, { baseRevision: 1, title: 'Segunda aba' });
    } catch (error) {
      conflict = error;
    }
    expect(conflict).toBeInstanceOf(ConflictError);
    if (!(conflict instanceof ConflictError)) {
      throw new Error('a escrita concorrente deveria falhar com conflito');
    }
    expect(conflict.details).toMatchObject({ currentRevision: 2 });
    expect(service.get(ctx, created.id)).toMatchObject({ title: 'Primeira aba', revision: 2 });
    expect(() => service.update(ctx, created.id, { baseRevision: 0, title: 'x' })).toThrow(
      ValidationError,
    );
  });

  it('S6: evento, calendário e página de outro usuário respondem 404', () => {
    const otherUserId = newId();
    const otherCalendarId = newId();
    const otherEventId = newId();
    const otherPageId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(calendarTableRef)
      .values({
        id: otherCalendarId,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        name: 'Alheio',
        palette: 'red',
      })
      .run();
    handle.db
      .insert(events)
      .values({
        id: otherEventId,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        calendarId: otherCalendarId,
        title: 'Compromisso alheio',
        startAt: at('2026-11-20', '09:00'),
        endAt: at('2026-11-20', '10:00'),
        timeZone: TZ,
      })
      .run();
    handle.db
      .insert(pages)
      .values({
        id: otherPageId,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        title: 'Nota alheia',
        titleKey: tagNameKey('Nota alheia'),
      })
      .run();

    expect(service.list(ctx, RANGE).items).toEqual([]);
    expect(() => service.get(ctx, otherEventId)).toThrow(NotFoundError);
    expect(() => service.update(ctx, otherEventId, { baseRevision: 1, title: 'x' })).toThrow(
      NotFoundError,
    );
    expect(() =>
      service.move(ctx, otherEventId, {
        baseRevision: 1,
        start: at('2026-11-21', '09:00'),
        end: at('2026-11-21', '10:00'),
      }),
    ).toThrow(NotFoundError);
    expect(() => service.delete(ctx, otherEventId, { scope: 'all' })).toThrow(NotFoundError);
    expect(() => service.duplicate(ctx, otherEventId, { occurrence: 0 })).toThrow(NotFoundError);
    expect(() => service.setReminders(ctx, otherEventId, { minutes: [10] })).toThrow(NotFoundError);

    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
        calendarId: otherCalendarId,
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.create(ctx, {
        ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
        pageId: otherPageId,
      }),
    ).toThrow(NotFoundError);

    const mine = service.create(ctx, timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')));
    expect(() => service.linkPage(ctx, mine.id, { pageId: otherPageId })).toThrow(NotFoundError);

    expect(service.list(otherUserCtx(otherUserId), RANGE).items.map((item) => item.id)).toEqual([
      otherEventId,
    ]);
  });

  it('apaga a série inteira e ela sai da lista e da leitura', () => {
    const created = service.create(
      ctx,
      timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
    );
    expect(service.delete(ctx, created.id, { scope: 'all' })).toMatchObject({
      eventId: created.id,
      revision: 2,
      split: null,
    });
    expect(service.list(ctx, RANGE).items).toEqual([]);
    expect(() => service.get(ctx, created.id)).toThrow(NotFoundError);
    expect(() => service.delete(ctx, created.id, { scope: 'all' })).toThrow(NotFoundError);
  });

  it('duplica a ocorrência como evento único', () => {
    const startAt = at('2026-11-16', '09:00');
    const created = service.create(ctx, {
      ...timed(startAt, at('2026-11-16', '10:00')),
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      reminderMinutes: [5],
    });
    const copy = service.duplicate(ctx, created.id, { occurrence: startAt });
    expect(copy).toMatchObject({
      title: created.title,
      startAt,
      endAt: created.endAt,
      rrule: null,
      revision: 1,
      exceptions: [],
      reminderMinutes: [5],
    });
    expect(copy.id).not.toBe(created.id);
    expect(service.list(ctx, RANGE).items).toHaveLength(2);
    expect(() =>
      service.duplicate(ctx, created.id, { occurrence: at('2026-11-17', '09:00') }),
    ).toThrow(ValidationError);

    const single = service.create(ctx, timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')));
    expect(() =>
      service.duplicate(ctx, single.id, { occurrence: at('2026-11-20', '09:00') }),
    ).not.toThrow();
    expect(() =>
      service.duplicate(ctx, single.id, { occurrence: at('2026-11-20', '09:01') }),
    ).toThrow(ValidationError);
  });

  it('liga a nota, troca lembretes e valida a janela do `get`', () => {
    const created = service.create(
      ctx,
      timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
    );
    const now = env.clock.now();
    const pageId = newId();
    handle.db
      .insert(pages)
      .values({
        id: pageId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Ata da reunião',
        titleKey: tagNameKey('Ata da reunião'),
      })
      .run();

    expect(service.linkPage(ctx, created.id, { pageId }).pageId).toBe(pageId);
    expect(service.linkPage(ctx, created.id, { pageId: null }).pageId).toBeNull();

    expect(service.setReminders(ctx, created.id, { minutes: [60, 10] }).reminderMinutes).toEqual([
      10, 60,
    ]);
    expect(service.setReminders(ctx, created.id, { minutes: [] }).reminderMinutes).toBeNull();

    const from = at('2026-11-01', '00:00');
    const tooFar = from + (LIMITS.agendaWindowDays + 1) * 24 * 60 * 60 * 1_000;
    expect(() => service.get(ctx, created.id, { from, to: tooFar })).toThrow(ValidationError);
    expect(() => service.get(ctx, created.id, { from })).toThrow(ValidationError);
  });
});

function seedGoogleCalendar(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(calendarTableRef)
    .values({
      id,
      userId: ctx.userId,
      name: 'Conta do Google',
      palette: 'blue',
      position: 9,
      isVisible: true,
      origin: 'google',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedProject(cupolaId = cupolas.ensurePersonal(ctx).id): string {
  const status = handle.db
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(and(eq(projectStatuses.cupolaId, cupolaId), eq(projectStatuses.kind, 'not_started')))
    .get();
  if (status === undefined) {
    throw new Error('faltou o status padr�o da c�pula');
  }
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projects)
    .values({
      id,
      userId: ctx.userId,
      cupolaId,
      statusId: status.id,
      name: 'Reforma',
      palette: 'blue',
      priority: 'none',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function userCtxOf(userId: string): Ctx {
  return {
    userId,
    actor: { type: 'user', id: userId },
    requestId: 'req-teste',
    now: env.clock.now,
  };
}

function seedPerson(name: string, userId = ctx.userId): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      name,
      nameKey: personNameKey(name),
      revision: 1,
    })
    .run();
  return id;
}

function liveEventPeople(eventId: string): string[] {
  return handle.db
    .select({ personId: eventPeople.personId })
    .from(eventPeople)
    .where(and(eq(eventPeople.eventId, eventId), isNull(eventPeople.deletedAt)))
    .orderBy(eventPeople.personId)
    .all()
    .map((row) => row.personId);
}

describe('fase 6: o bloco de tempo continua local e na janela (6.4)', () => {
  it('recusa calend�rio do Google, dia inteiro, repeti��o e dura��o fora da faixa', () => {
    const task = tasks.create(ctx, { title: 'Bloco local', dueDate: '2026-11-20' });
    const startAt = at('2026-11-20', '14:00');
    const block = tasks.createTimeBlock(ctx, task.id, {
      startAt,
      endAt: startAt + 30 * 60_000,
    });
    expect(service.get(ctx, block.id)).toMatchObject({ taskId: task.id });

    const mirror = seedGoogleCalendar();
    expect(() =>
      service.update(ctx, block.id, { baseRevision: block.revision, calendarId: mirror }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, block.id, {
        baseRevision: block.revision,
        allDay: true,
        startDate: '2026-11-20',
        endDate: '2026-11-20',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, block.id, { baseRevision: block.revision, rrule: 'FREQ=DAILY' }),
    ).toThrow(ValidationError);
    expect(() =>
      service.update(ctx, block.id, {
        baseRevision: block.revision,
        startAt,
        endAt: startAt + 10 * 60 * 60_000,
      }),
    ).toThrow(ValidationError);

    const renamed = service.update(ctx, block.id, {
      baseRevision: block.revision,
      title: 'Bloco renomeado',
    });
    expect(renamed).toMatchObject({ eventId: block.id, revision: block.revision + 1 });
    expect(service.get(ctx, block.id)).toMatchObject({
      title: 'Bloco renomeado',
      taskId: task.id,
      calendarId: block.calendarId,
    });
  });

  it('viewer n�o edita nem apaga o bloco; n�o-membro recebe 404; apagar o bloco mant�m a tarefa', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const memberId = syntheticUser('Edna');
    cupolas.addMember(ctx, cupola.id, memberId, 'editor');
    const project = seedProject(cupola.id);
    const task = tasks.create(ctx, { title: 'Do projeto', projectId: project });
    const memberCtx = userCtxOf(memberId);
    const startAt = at('2026-11-20', '15:00');
    const block = tasks.createTimeBlock(memberCtx, task.id, {
      startAt,
      endAt: startAt + 30 * 60_000,
    });

    const membership = cupolas
      .members(ctx, cupola.id)
      .items.find((item) => item.userId === memberId);
    if (membership === undefined) {
      throw new Error('faltou o v�nculo do membro');
    }
    cupolas.setRole(ctx, cupola.id, memberId, 'viewer', membership.revision);

    expect(() =>
      service.update(memberCtx, block.id, { baseRevision: block.revision, title: 'Outro' }),
    ).toThrow(ForbiddenError);
    expect(() => service.delete(memberCtx, block.id, { scope: 'all' })).toThrow(ForbiddenError);

    const outsiderCtx = userCtxOf(syntheticUser('Fora'));
    const own = tasks.createTimeBlock(ctx, task.id, {
      startAt,
      endAt: startAt + 30 * 60_000,
    });
    expect(() =>
      service.update(outsiderCtx, own.id, { baseRevision: own.revision, title: 'Outro' }),
    ).toThrow(NotFoundError);

    service.delete(ctx, own.id, { scope: 'all' });
    expect(() => service.get(ctx, own.id)).toThrow(NotFoundError);
    expect(tasks.get(ctx, task.id).id).toBe(task.id);
    expect(service.get(memberCtx, block.id).taskId).toBe(task.id);
  });
});

describe('fase 7: pessoas no evento', () => {
  it('cria o evento com pessoas e o detalhe devolve id, nome, apelido e foto (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');

    const created = service.create(ctx, {
      ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
      personIds: [helena, tomas],
    });

    expect(created.people).toEqual([
      { id: helena, name: 'Helena Prado', nickname: null, photoFileId: null },
      { id: tomas, name: 'Tomás', nickname: null, photoFileId: null },
    ]);
    expect(service.get(ctx, created.id).people).toEqual(created.people);
    expect(liveEventPeople(created.id)).toEqual([helena, tomas].sort());
  });

  it('a edição substitui o conjunto e a lista vazia desliga todas (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');
    const created = service.create(ctx, {
      ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
      personIds: [helena, tomas],
    });

    service.update(ctx, created.id, { baseRevision: 1, personIds: [tomas] });
    expect(service.get(ctx, created.id).people?.map((person) => person.id)).toEqual([tomas]);

    service.update(ctx, created.id, { baseRevision: 2, personIds: [] });
    expect(service.get(ctx, created.id).people).toEqual([]);
    expect(liveEventPeople(created.id)).toEqual([]);
  });

  it('editar esta e as seguintes leva as pessoas para a série nova (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');
    const startAt = at('2026-11-16', '09:00');
    const created = service.create(ctx, {
      ...timed(startAt, at('2026-11-16', '10:00')),
      rrule: 'FREQ=WEEKLY;COUNT=4',
      personIds: [helena],
    });

    const result = service.update(ctx, created.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: at('2026-11-23', '09:00'),
      personIds: [tomas],
    });

    expect(result.eventId).not.toBe(created.id);
    expect(service.get(ctx, result.eventId).people?.map((person) => person.id)).toEqual([tomas]);
    expect(service.get(ctx, created.id).people?.map((person) => person.id)).toEqual([helena]);
    expect(liveEventPeople(created.id)).toEqual([helena]);
    expect(liveEventPeople(result.eventId)).toEqual([tomas]);
  });

  it('mover esta e as seguintes mantém as pessoas na série nova (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const startAt = at('2026-11-16', '09:00');
    const created = service.create(ctx, {
      ...timed(startAt, at('2026-11-16', '10:00')),
      rrule: 'FREQ=WEEKLY;COUNT=4',
      personIds: [helena],
    });

    const result = service.move(ctx, created.id, {
      baseRevision: 1,
      scope: 'following',
      occurrence: at('2026-11-23', '09:00'),
      start: at('2026-11-23', '11:00'),
      end: at('2026-11-23', '12:00'),
    });

    expect(result.eventId).not.toBe(created.id);
    expect(service.get(ctx, result.eventId).people?.map((person) => person.id)).toEqual([helena]);
  });

  it('recusa acima de 50 pessoas, pessoa inexistente e pessoa de outro dono com 404 (2.8)', () => {
    const ids = Array.from({ length: LIMITS.eventPeople + 1 }, () => newId());
    const base = timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00'));
    expect(() => service.create(ctx, { ...base, personIds: ids })).toThrow(ValidationError);
    expect(() => service.create(ctx, { ...base, personIds: [newId()] })).toThrow(NotFoundError);

    const created = service.create(ctx, base);
    expect(() => service.update(ctx, created.id, { baseRevision: 1, personIds: ids })).toThrow(
      ValidationError,
    );
    expect(() =>
      service.update(ctx, created.id, { baseRevision: 1, personIds: [newId()] }),
    ).toThrow(NotFoundError);

    const otherUser = syntheticUser('Outra pessoa');
    const foreign = seedPerson('Alheia', otherUser);
    expect(() => service.create(ctx, { ...base, personIds: [foreign] })).toThrow(NotFoundError);
    expect(() =>
      service.update(ctx, created.id, { baseRevision: 1, personIds: [foreign] }),
    ).toThrow(NotFoundError);

    const fifty = Array.from({ length: LIMITS.eventPeople }, () => seedPerson('Pessoa'));
    const full = service.create(ctx, { ...base, personIds: fifty });
    expect(full.people).toHaveLength(LIMITS.eventPeople);
  });

  it('apagar o evento desliga os vínculos e o desfazer devolve (2.8)', () => {
    const helena = seedPerson('Helena Prado');
    const created = service.create(ctx, {
      ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
      personIds: [helena],
    });

    service.delete(ctx, created.id, { scope: 'all' });
    expect(() => service.get(ctx, created.id)).toThrow(NotFoundError);
    expect(liveEventPeople(created.id)).toEqual([]);

    const removeEntry = activity
      .list(ctx, { limit: 50 })
      .items.find((entry) => entry.entityType === 'event_delete');
    if (removeEntry === undefined) {
      throw new Error('a exclusão deveria estar no histórico');
    }
    expect(removeEntry.before?.['personLinkIds']).toEqual([expect.any(String)]);
    activity.undo(ctx, removeEntry.id);
    expect(service.get(ctx, created.id).people?.map((person) => person.id)).toEqual([helena]);
    expect(liveEventPeople(created.id)).toEqual([helena]);
  });

  it('insere pessoas sem tocar em interação, contato ou cadência da pessoa (I5)', () => {
    const helena = seedPerson('Helena Prado');
    const created = service.create(ctx, {
      ...timed(at('2026-11-20', '09:00'), at('2026-11-20', '10:00')),
      personIds: [helena],
    });
    service.update(ctx, created.id, { baseRevision: 1, title: 'Encontro' });
    service.update(ctx, created.id, { baseRevision: 2, personIds: [helena] });

    expect(handle.db.select().from(personInteractions).all()).toEqual([]);
    expect(
      activity.list(ctx, { limit: 50 }).items.filter((e) => e.entityType.startsWith('person')),
    ).toEqual([]);
  });

  it('evento espelhado do Google não ganha vínculo na importação (2.8)', () => {
    const importedId = newId();
    const now = env.clock.now();
    handle.db
      .insert(events)
      .values({
        id: importedId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        calendarId,
        title: 'Do Google',
        allDay: false,
        startAt: at('2026-11-21', '09:00'),
        endAt: at('2026-11-21', '10:00'),
        timeZone: TZ,
        origin: 'google',
        googleEventId: 'google-abc',
        revision: 1,
      })
      .run();

    expect(service.get(ctx, importedId).people).toEqual([]);
    expect(liveEventPeople(importedId)).toEqual([]);
  });
});
