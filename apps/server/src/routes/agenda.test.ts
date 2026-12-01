import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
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

const TZ = 'America/Sao_Paulo';
const DAY = 86_400_000;
const HOUR = 3_600_000;

function today(): string {
  return formatDay(FIXED_NOW, TZ);
}

async function createCalendar(signed: Signed): Promise<string> {
  const response = await call(signed.app, `${API}/calendars`, {
    cookie: signed.cookie,
    json: { name: 'Pessoal', palette: 'blue' },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createEvent(
  signed: Signed,
  calendarId: string,
  startAt: number,
  title: string,
): Promise<string> {
  const response = await call(signed.app, `${API}/events`, {
    cookie: signed.cookie,
    json: {
      calendarId,
      title,
      allDay: false,
      startAt,
      endAt: startAt + HOUR,
      timeZone: TZ,
    },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function itemsOf(feed: Record<string, unknown>): Record<string, unknown>[] {
  const { items } = feed;
  return Array.isArray(items) ? items.map(record) : [];
}

function feedUrl(from: number, to: number, extra = ''): string {
  return `${API}/agenda/feed?from=${from}&to=${to}${extra}`;
}

describe('agenda: fontes', () => {
  it('lista as nove fontes com rótulo, ícone e paletas', async () => {
    const signed = await signedIn();
    const sources = await readItems(
      await call(signed.app, `${API}/agenda/sources`, { cookie: signed.cookie }),
    );
    expect(sources.map((source) => source.id)).toEqual([
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
      'finance',
      'projects',
      'people',
      'travel',
    ]);
    expect(
      sources.every((source) => typeof source.label === 'string' && source.label.length > 0),
    ).toBe(true);
    expect(sources.map((source) => source.icon)).toEqual([
      'calendar-days',
      'square-check',
      'list-checks',
      'alarm-clock',
      'list-checks',
      'wallet',
      'folder-kanban',
      'users-round',
      'plane',
    ]);
    for (const source of sources) {
      expect(Array.isArray(source.palettes) && source.palettes.length > 0).toBe(true);
    }
  });
});

describe('agenda: feed', () => {
  it('traz evento, tarefa, rotina e lembrete na mesma janela', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const now = FIXED_NOW;
    const eventId = await createEvent(signed, calendarId, now + HOUR, 'Dentista');

    const task = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Pagar conta', dueDate: today() },
    });
    expect(task.status).toBe(201);

    const routine = await call(signed.app, `${API}/routines`, {
      cookie: signed.cookie,
      json: { title: 'Rotina da manhã', startTime: '07:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
    });
    expect(routine.status).toBe(201);

    const reminder = await call(signed.app, `${API}/reminders`, {
      cookie: signed.cookie,
      json: { title: 'Tomar remédio', dueAt: now + 30 * 60_000 },
    });
    expect(reminder.status).toBe(201);

    const feed = await readJson(
      await call(signed.app, feedUrl(now - DAY, now + 2 * DAY), { cookie: signed.cookie }),
    );
    const items = itemsOf(feed);
    expect(feed.truncated).toBe(false);
    expect(feed.nextCursor).toBeNull();
    expect(new Set(items.map((item) => item.kind))).toEqual(
      new Set(['event', 'task', 'routine', 'reminder']),
    );
    expect(items.find((item) => item.kind === 'event')).toMatchObject({
      id: eventId,
      title: 'Dentista',
      navigable: true,
      meta: { calendarId },
    });
    expect(items.find((item) => item.kind === 'task')).toMatchObject({
      title: 'Pagar conta',
      palette: 'orange',
      meta: { status: 'open' },
    });
    expect(items.find((item) => item.kind === 'routine')).toMatchObject({
      title: 'Rotina da manhã',
      palette: 'green',
    });
    const reminderItem = items.find((item) => item.kind === 'reminder');
    expect(reminderItem).toMatchObject({
      title: 'Tomar remédio',
      navigable: true,
    });
    expect(reminderItem?.meta).toBeDefined();
    const reminderMeta = reminderItem?.meta;
    const reminderLink: unknown =
      typeof reminderMeta === 'object' && reminderMeta !== null
        ? Reflect.get(reminderMeta, 'link')
        : undefined;
    expect(reminderLink).toMatch(/^\/\?lembrete=/);

    const onlyReminders = await readItems(
      await call(signed.app, feedUrl(now - DAY, now + 2 * DAY, '&sources=reminders'), {
        cookie: signed.cookie,
      }),
    );
    expect(onlyReminders.map((item) => item.kind)).toEqual(['reminder']);
  });

  it('S3: recusa janela de 63 dias e fonte desconhecida', async () => {
    const signed = await signedIn();
    const now = FIXED_NOW;
    const wide = await call(signed.app, feedUrl(now, now + 63 * DAY), { cookie: signed.cookie });
    expect(wide.status).toBe(400);
    expect((await readError(wide)).code).toBe('validation_error');

    const unknown = await call(signed.app, feedUrl(now, now + DAY, '&sources=nao_existe'), {
      cookie: signed.cookie,
    });
    expect(unknown.status).toBe(400);

    expect(
      (await call(signed.app, feedUrl(now + DAY, now), { cookie: signed.cookie })).status,
    ).toBe(400);
  });

  it('fim de janela fora do calendário aceito é 400 com mensagem própria (SEG-2-09)', async () => {
    const signed = await signedIn();
    const max = 8_640_000_000_000_000;
    const response = await call(
      signed.app,
      `${API}/agenda/feed?from=${String(max - DAY)}&to=${String(max)}`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(400);
    const error = await readError(response);
    expect(error.code).toBe('validation_error');
  });

  it('pagina por cursor; cortar a página não marca truncated (o corte é do orçamento)', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const now = FIXED_NOW;
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      ids.push(await createEvent(signed, calendarId, now + (index + 1) * HOUR, `Evento ${index}`));
    }

    const first = await readJson(
      await call(signed.app, feedUrl(now - DAY, now + DAY, '&sources=events&limit=2'), {
        cookie: signed.cookie,
      }),
    );
    expect(first.truncated).toBe(false);
    const firstItems = itemsOf(first);
    expect(firstItems).toHaveLength(2);
    const cursor = text(first.nextCursor);
    expect(cursor.length).toBeGreaterThan(0);

    const second = await readJson(
      await call(
        signed.app,
        feedUrl(
          now - DAY,
          now + DAY,
          `&sources=events&limit=2&cursor=${encodeURIComponent(cursor)}`,
        ),
        { cookie: signed.cookie },
      ),
    );
    const secondItems = itemsOf(second);
    expect(secondItems).toHaveLength(1);
    expect(secondItems[0]?.id).toBe(ids[2]);
    expect([...firstItems, ...secondItems].map((item) => item.id)).toEqual(ids);
  });

  it('a janela de um mês com mais itens que a página devolve tudo ao seguir o cursor', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const now = FIXED_NOW;
    const ids: string[] = [];
    for (let index = 0; index < 120; index += 1) {
      ids.push(
        await createEvent(signed, calendarId, now + index * 60_000, `Evento ${String(index)}`),
      );
    }
    const from = now - DAY;
    const to = now + 30 * DAY;
    const walked: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page += 1) {
      const suffix = `&sources=events&limit=100${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`;
      const feed = await readJson(
        await call(signed.app, feedUrl(from, to, suffix), { cookie: signed.cookie }),
      );
      expect(feed.truncated).toBe(false);
      const items = itemsOf(feed);
      expect(items.length).toBeLessThanOrEqual(100);
      walked.push(...items.map((item) => text(item.id)));
      const next = feed.nextCursor;
      cursor = next === null ? null : text(next);
      if (cursor === null) break;
    }
    expect(cursor).toBeNull();
    expect(walked).toEqual(ids);
  });

  it('S3: 401 ocorrências de uma fonte e mais de 1 000 itens na janela viram truncated', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const now = FIXED_NOW;
    const end = now + 62 * DAY;

    for (let index = 0; index < 7; index += 1) {
      const startAt = now + HOUR + index * 60_000;
      const response = await call(signed.app, `${API}/events`, {
        cookie: signed.cookie,
        json: {
          calendarId,
          title: `Série ${index}`,
          allDay: false,
          startAt,
          endAt: startAt + 30 * 60_000,
          timeZone: TZ,
          rrule: 'FREQ=DAILY',
        },
      });
      expect(response.status).toBe(201);
    }

    const onlyEvents = await readJson(
      await call(signed.app, feedUrl(now, end, '&sources=events&limit=100'), {
        cookie: signed.cookie,
      }),
    );
    expect(itemsOf(onlyEvents)).toHaveLength(100);
    expect(onlyEvents.truncated).toBe(true);
    expect(onlyEvents.nextCursor === null).toBe(false);

    for (let index = 0; index < 7; index += 1) {
      const response = await call(signed.app, `${API}/routines`, {
        cookie: signed.cookie,
        json: {
          title: `Rotina ${index}`,
          startTime: '07:00',
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        },
      });
      expect(response.status).toBe(201);
    }
    for (let index = 0; index < 4; index += 1) {
      const response = await call(signed.app, `${API}/reminders`, {
        cookie: signed.cookie,
        json: { title: `Lembrete ${index}`, dueAt: now + HOUR, rrule: 'FREQ=DAILY' },
      });
      expect(response.status).toBe(201);
    }

    const all = await readJson(
      await call(signed.app, feedUrl(now, end, '&limit=100'), { cookie: signed.cookie }),
    );
    expect(itemsOf(all)).toHaveLength(100);
    expect(all.truncated).toBe(true);
    expect(all.nextCursor === null).toBe(false);
  });
});
