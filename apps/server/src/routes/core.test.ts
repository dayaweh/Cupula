import { afterEach, describe, expect, it } from 'vitest';
import { formatDay, zonedDateTimeToInstant } from '@cupula/domain';
import type { Ctx } from '@cupula/domain';
import {
  API,
  call,
  cleanup,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';
const MINUTE_MS = 60_000;

interface Seeded extends Signed {
  readonly ctx: Ctx;
}

async function seeded(): Promise<Seeded> {
  const harness = await signedIn();
  const token = harness.cookie.slice(harness.cookie.indexOf('=') + 1);
  return {
    ...harness,
    ctx: harness.vault.ctx(harness.vault.authenticate(token), 'teste-nucleo'),
  };
}

describe('configurações: bloco calendar e fuso (3.6)', () => {
  it('lê os padrões e grava o timeZone em users.timezone', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const initial = await readJson(await call(app, `${API}/settings`, { cookie }));
    expect(initial.calendar).toEqual({
      weekStartsOn: 0,
      hiddenSources: [],
      defaultCalendarId: null,
      timeZone: null,
      habitsInGrid: false,
    });

    const patched = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { weekStartsOn: 2, timeZone: 'Europe/Lisbon' } },
    });
    expect(patched.status).toBe(200);
    expect(await readJson(patched)).toMatchObject({
      calendar: { weekStartsOn: 2, timeZone: 'Europe/Lisbon' },
    });

    expect(vault.services.settings.get(ctx).calendar.timeZone).toBe('Europe/Lisbon');
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      calendar: { weekStartsOn: 2, timeZone: 'Europe/Lisbon', hiddenSources: [] },
    });

    const back = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { timeZone: 'America/Sao_Paulo' } },
    });
    expect(back.status).toBe(200);
    expect(await readJson(back)).toMatchObject({
      calendar: { timeZone: null, weekStartsOn: 2 },
    });
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      calendar: { timeZone: null, weekStartsOn: 2 },
    });
  });

  it('aceita hiddenSources conhecidas e o defaultCalendarId do usuário', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const calendarId = vault.services.calendars.ensureDefault(ctx).id;

    const patched = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { hiddenSources: ['events', 'tasks'], defaultCalendarId: calendarId } },
    });
    expect(patched.status).toBe(200);
    expect(await readJson(patched)).toMatchObject({
      calendar: { hiddenSources: ['events', 'tasks'], defaultCalendarId: calendarId },
    });

    const unknownSource = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { hiddenSources: ['nao_existe'] } },
    });
    expect(unknownSource.status).toBe(400);
    const unknownCalendar = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { defaultCalendarId: MISSING_ID } },
    });
    expect(unknownCalendar.status).toBe(404);
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      calendar: { hiddenSources: ['events', 'tasks'], defaultCalendarId: calendarId },
    });
  });

  it('REV-4-12: hábitos só por habitsInGrid; hiddenSources recusa a fonte', async () => {
    const { app, cookie } = await seeded();

    const hidden = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { hiddenSources: ['habits'] } },
    });
    expect(hidden.status).toBe(400);

    const on = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { calendar: { habitsInGrid: true } },
    });
    expect(on.status).toBe(200);
    expect(await readJson(on)).toMatchObject({ calendar: { habitsInGrid: true } });
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      calendar: { habitsInGrid: true, hiddenSources: [] },
    });
  });

  it('S4 pela API: fuso fora da lista IANA dá 400 e não grava', async () => {
    const { app, cookie } = await seeded();
    const hostile = ['../../etc/passwd', 'Foo/Bar', '', '+05:00', 'a'.repeat(300)];
    for (const timeZone of hostile) {
      const response = await call(app, `${API}/settings`, {
        method: 'PATCH',
        cookie,
        json: { calendar: { timeZone } },
      });
      expect([timeZone, response.status]).toEqual([timeZone, 400]);
      const error = await readError(response);
      expect(error.code).toBe('validation_error');
      expect(error.message).not.toContain('etc');
    }
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      calendar: { timeZone: null },
    });
  });
});

describe('lembretes: source e occurrenceAt (5.5)', () => {
  it('filtra pela origem derivada de entity_type e expõe a ocorrência', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const task = await call(app, `${API}/tasks`, { cookie, json: { title: 'Pagar a conta' } });
    expect(task.status).toBe(201);
    const taskId = text((await readJson(task)).id);
    const dueAt = FIXED_NOW + MINUTE_MS;

    const standalone = await call(app, `${API}/reminders`, {
      cookie,
      json: { title: 'Avulso', dueAt },
    });
    expect(standalone.status).toBe(201);
    const fromTask = await call(app, `${API}/reminders`, {
      cookie,
      json: { title: 'Da tarefa', dueAt, entityType: 'task', entityId: taskId },
    });
    expect(fromTask.status).toBe(201);

    const standaloneItems = await readItems(
      await call(app, `${API}/reminders?source=standalone`, { cookie }),
    );
    expect(standaloneItems.map((item) => item.title)).toEqual(['Avulso']);
    expect(standaloneItems[0]).toMatchObject({ occurrenceAt: null, entityType: null });

    expect(
      (await readItems(await call(app, `${API}/reminders?source=task`, { cookie }))).map(
        (item) => item.title,
      ),
    ).toEqual(['Da tarefa']);
    expect(await readItems(await call(app, `${API}/reminders?source=event`, { cookie }))).toEqual(
      [],
    );
    expect(await readItems(await call(app, `${API}/reminders?source=page`, { cookie }))).toEqual(
      [],
    );

    const recurring = await call(app, `${API}/reminders`, {
      cookie,
      json: { title: 'Toda semana', dueAt, rrule: 'FREQ=WEEKLY;BYDAY=MO' },
    });
    expect(recurring.status).toBe(201);
    const recurringBody = await readJson(recurring);
    expect(recurringBody).toMatchObject({ occurrenceAt: dueAt, rrule: 'FREQ=WEEKLY;BYDAY=MO' });

    const invalid = await call(app, `${API}/reminders?source=qualquer`, { cookie });
    expect(invalid.status).toBe(400);
    expect((await readError(invalid)).code).toBe('validation_error');
    expect(vault.services.reminders.list(ctx, { limit: 50 }).items).toHaveLength(3);
  });
});

describe('busca: event, task e routine (3.5)', () => {
  it('devolve os tipos novos e respeita entityTypes', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const calendarId = vault.services.calendars.ensureDefault(ctx).id;
    const startAt = zonedDateTimeToInstant('2026-11-20', '09:00', TIME_ZONE);
    const event = vault.services.events.create(ctx, {
      calendarId,
      title: 'Kickoff do produto',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TIME_ZONE,
    });
    const task = vault.services.tasks.create(ctx, { title: 'Kickoff com o time' });
    const routine = vault.services.routines.create(ctx, {
      title: 'Kickoff matinal',
      startTime: '07:00',
      daysOfWeek: [1, 2, 3, 4, 5],
    });

    const all = await readItems(await call(app, `${API}/search?q=kickoff`, { cookie }));
    expect(all.map((item) => item.entityType)).toEqual(
      expect.arrayContaining(['event', 'task', 'routine']),
    );
    expect(all.map((item) => item.entityId)).toEqual(
      expect.arrayContaining([event.id, task.id, routine.id]),
    );

    const onlyTask = await readItems(
      await call(app, `${API}/search?q=kickoff&entityTypes=task`, { cookie }),
    );
    expect(onlyTask).toEqual([expect.objectContaining({ entityType: 'task', entityId: task.id })]);

    const eventAndRoutine = await readItems(
      await call(app, `${API}/search?q=kickoff&entityTypes=event,routine`, { cookie }),
    );
    expect(eventAndRoutine.map((item) => item.entityType).sort()).toEqual(['event', 'routine']);
  });
});

describe('notificações: link montado pelo servidor (S13)', () => {
  it('evento, tarefa e rotina abrem o item certo sem texto do usuário no caminho', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const calendarId = vault.services.calendars.ensureDefault(ctx).id;
    const startAt = zonedDateTimeToInstant('2026-11-20', '09:00', TIME_ZONE);
    const event = vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião <b>perigosa</b>',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TIME_ZONE,
    });
    const task = vault.services.tasks.create(ctx, { title: 'Tarefa "com aspas"' });
    const routine = vault.services.routines.create(ctx, {
      title: 'Rotina #1 <script>',
      startTime: '07:00',
      daysOfWeek: [1],
    });

    const now = FIXED_NOW;
    const past = now - MINUTE_MS;
    vault.services.reminders.createForOccurrence(ctx, {
      title: 'Aviso do evento',
      dueAt: past,
      occurrenceAt: event.startAt,
      entityType: 'event',
      entityId: event.id,
    });
    vault.services.reminders.createForOccurrence(ctx, {
      title: 'Aviso da tarefa',
      dueAt: past,
      occurrenceAt: startAt,
      entityType: 'task',
      entityId: task.id,
    });
    vault.services.reminders.createForOccurrence(ctx, {
      title: 'Aviso da rotina',
      dueAt: past,
      occurrenceAt: startAt,
      entityType: 'routine',
      entityId: routine.id,
    });
    expect(vault.services.reminders.fireDue(ctx)).toEqual({ fired: 3 });

    const items = await readItems(await call(app, `${API}/notifications`, { cookie }));
    const linkOf = (title: string): unknown =>
      items.find((item) => item.title === title)?.link ?? null;
    const day = formatDay(startAt, TIME_ZONE);
    expect(linkOf('Aviso do evento')).toBe(`/calendario?evento=${event.id}&data=${day}`);
    expect(linkOf('Aviso da tarefa')).toBe(`/calendario/tarefas?tarefa=${task.id}`);
    expect(linkOf('Aviso da rotina')).toBe(`/calendario/rotinas?rotina=${routine.id}&dia=${day}`);
    for (const link of [linkOf('Aviso do evento'), linkOf('Aviso da tarefa')]) {
      expect(link).not.toContain('Reunião');
      expect(link).not.toContain('aspas');
    }
  });
});
