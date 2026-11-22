import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { API, call, cleanup, readItems, readJson, signedIn, text } from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

afterEach(cleanup);

const TIME_ZONE = 'America/Sao_Paulo';
const PRIMARY = 'ana@example.com';
const OTHER = 'trabalho';
const HOUR = 3_600_000;
const DAY = 86_400_000;

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function today(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

function daysAhead(days: number): { readonly month: number; readonly day: number } {
  const day = formatDay(Date.now() + days * DAY, TIME_ZONE);
  return { month: Number(day.slice(5, 7)), day: Number(day.slice(8, 10)) };
}

async function createPerson(
  signed: Signed,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return record(await readJson(response));
}

describe('pessoas na agenda, no sino e na busca', () => {
  it('a fonte Pessoas aparece na agenda com aniversário de dia inteiro e idade', async () => {
    const signed = await signedIn();
    const sources = await readItems(
      await call(signed.app, `${API}/agenda/sources`, { cookie: signed.cookie }),
    );
    expect(sources.map((source) => source.id)).toContain('people');

    const birthday = daysAhead(4);
    const year = Number(today().slice(0, 4)) - 34;
    const person = await createPerson(signed, {
      name: 'Helena Prado',
      birthday: { ...birthday, year },
    });
    const occurrenceDay = formatDay(Date.now() + 4 * DAY, TIME_ZONE);
    const age = Number(occurrenceDay.slice(0, 4)) - year;

    const from = Date.now();
    const to = from + 62 * DAY;
    const feed = await readJson(
      await call(signed.app, `${API}/agenda/feed?from=${from}&to=${to}&sources=people`, {
        cookie: signed.cookie,
      }),
    );
    const items = Array.isArray(feed.items) ? feed.items.map(record) : [];
    expect(items).toMatchObject([
      {
        kind: 'person',
        allDay: true,
        palette: 'magenta',
        icon: 'users-round',
        meta: {
          personId: text(person.id),
          personName: 'Helena Prado',
          personItem: 'birthday',
          age,
        },
      },
    ]);
    const [item] = items;
    expect(text(item?.title)).toContain('Helena Prado');
    expect(text(item?.title)).toContain(String(age));
  });

  it('o sino semeia aniversário e cadência uma vez e apagar a pessoa limpa o pendente', async () => {
    const signed = await signedIn();
    const birthday = daysAhead(4);
    const aniversariante = await createPerson(signed, {
      name: 'Helena Prado',
      birthday,
      remindDaysBefore: 3,
    });
    const atrasada = await createPerson(signed, {
      name: 'Tomás Lima',
      contactEveryDays: 30,
    });
    await call(signed.app, `${API}/people/${text(atrasada.id)}/interactions`, {
      cookie: signed.cookie,
      json: {
        kind: 'call',
        occurredOn: formatDay(Date.now() - 29 * DAY, TIME_ZONE),
        summary: 'Ligação',
      },
    });

    await signed.vault.scheduler.tick();
    const seeded = await readItems(
      await call(signed.app, `${API}/reminders?status=pending`, { cookie: signed.cookie }),
    );
    const birthdayReminder = seeded.find((reminder) => reminder.entityType === 'person_birthday');
    expect(birthdayReminder).toMatchObject({
      title: 'Aniversário · Helena Prado',
      entityId: text(aniversariante.id),
    });
    const contactReminder = seeded.find((reminder) => reminder.entityType === 'person_cadence');
    expect(contactReminder).toMatchObject({
      title: 'Falar com Tomás Lima',
      entityId: text(atrasada.id),
    });

    await signed.vault.scheduler.tick();
    const again = await readItems(
      await call(signed.app, `${API}/reminders?status=pending`, { cookie: signed.cookie }),
    );
    expect(again.filter((reminder) => reminder.entityType === 'person_birthday')).toHaveLength(1);

    await call(signed.app, `${API}/people/${text(aniversariante.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    const afterDelete = await readItems(
      await call(signed.app, `${API}/reminders?status=pending`, { cookie: signed.cookie }),
    );
    expect(afterDelete.some((reminder) => reminder.entityType === 'person_birthday')).toBe(false);
  });

  it('a busca acha pelo nome, empresa e só pelos dígitos do telefone', async () => {
    const signed = await signedIn();
    const person = await createPerson(signed, {
      name: 'Helena Prado',
      company: 'Ateliê Prado',
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
    });
    for (const term of ['Helena', 'Ateliê', '11987654321', '98765']) {
      const items = await readItems(
        await call(signed.app, `${API}/search?q=${encodeURIComponent(term)}&entityTypes=person`, {
          cookie: signed.cookie,
        }),
      );
      expect([term, items.map((item) => item.entityId)]).toEqual([term, [text(person.id)]]);
    }
  });
});

describe('pessoas em tarefas e eventos', () => {
  it('concluir a tarefa não é interação e o evento passado conta uma vez', async () => {
    const signed = await signedIn();
    const person = await createPerson(signed, { name: 'Helena Prado' });
    const id = text(person.id);
    const [calendar] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );

    const task = await readJson(
      await call(signed.app, `${API}/tasks`, {
        cookie: signed.cookie,
        json: { title: 'Comprar flores', personIds: [id] },
      }),
    );
    const completed = await call(signed.app, `${API}/tasks/${text(task.id)}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: task.revision },
    });
    expect(completed.status).toBe(200);
    const untouched = await readJson(
      await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie }),
    );
    expect(untouched).toMatchObject({ lastContactDay: null, isDue: false });
    expect(
      await readJson(
        await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
      ),
    ).toMatchObject({ items: [] });

    const startAt = Date.now() - 2 * DAY;
    const event = await readJson(
      await call(signed.app, `${API}/events`, {
        cookie: signed.cookie,
        json: {
          calendarId: text(calendar?.id),
          title: 'Jantar',
          allDay: false,
          startAt,
          endAt: startAt + HOUR,
          timeZone: TIME_ZONE,
          personIds: [id],
        },
      }),
    );
    const detail = await readJson(
      await call(signed.app, `${API}/people/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({
      lastContactDay: formatDay(startAt, TIME_ZONE),
      counters: { events: 1, tasks: 1, interactions: 0 },
    });
    const interactions = await readJson(
      await call(signed.app, `${API}/people/${id}/interactions`, { cookie: signed.cookie }),
    );
    expect(interactions.items).toMatchObject([{ id: text(event.id), derived: true }]);
  });
});

describe('nada de Pessoas vai ao Google', () => {
  let fake: GoogleFakeServer;
  const savedEnv = new Map<string, string | undefined>();

  function setEnv(name: string, value: string): void {
    if (!savedEnv.has(name)) {
      savedEnv.set(name, process.env[name]);
    }
    process.env[name] = value;
  }

  function useFakeGoogle(): void {
    setEnv('CUPULA_E2E', '1');
    setEnv('CUPULA_GOOGLE_TEST_ENDPOINTS', fake.url);
    setEnv('GOOGLE_CLIENT_ID', FAKE_GOOGLE_CLIENT_ID);
    setEnv('GOOGLE_CLIENT_SECRET', FAKE_GOOGLE_CLIENT_SECRET); // scan-secrets: allow (valor fictício do servidor falso)
  }

  beforeEach(async () => {
    fake = await startGoogleFakeServer();
    fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true, backgroundColor: '#1e88e5' });
    fake.addCalendar({ id: OTHER, summary: 'Trabalho', backgroundColor: '#2e7d32' });
  });

  afterEach(async () => {
    await fake.close();
    for (const [name, value] of savedEnv) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = value;
      }
    }
    savedEnv.clear();
  });

  async function connect(signed: Signed): Promise<void> {
    const started = await call(signed.app, `${API}/integrations/google/connect`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(started.status).toBe(200);
    const { authorizationUrl } = await readJson(started);
    const authorization = await fetch(text(authorizationUrl), { redirect: 'manual' });
    const location = authorization.headers.get('location');
    if (location === null) {
      throw new Error('o servidor falso não devolveu o Location do callback.');
    }
    const target = new URL(location);
    const code = target.searchParams.get('code');
    const state = target.searchParams.get('state');
    if (code === null || state === null) {
      throw new Error('o servidor falso não devolveu code e state.');
    }
    await signed.vault.services.googleAccounts.completeConnect({ code, state });
    const selected = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: {
        items: [
          { googleCalendarId: PRIMARY, isSelected: true },
          { googleCalendarId: OTHER, isSelected: false },
        ],
      },
    });
    expect(selected.status).toBe(200);
  }

  it('o evento com pessoa sai sem `attendees` e sem nome, e-mail ou telefone', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);

    const person = await createPerson(signed, {
      name: 'Helena Prado',
      birthday: daysAhead(10),
      dates: [{ label: 'Casamento Secreto', month: 5, day: 3, yearly: true }],
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '+55 11 98765-4321' }],
    });
    const calendars = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const mirror = calendars.find((calendar) => calendar.origin === 'google');
    if (mirror === undefined) {
      throw new Error('Esperava o calendário espelho do Google.');
    }

    const startAt = Date.now() + DAY;
    const created = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: text(mirror.id),
        title: 'Consulta',
        allDay: false,
        startAt,
        endAt: startAt + HOUR,
        timeZone: TIME_ZONE,
        personIds: [text(person.id)],
      },
    });
    expect(created.status).toBe(201);
    const createdEvent = await readJson(created);

    fake.clearRequests();
    const sync = await call(signed.app, `${API}/integrations/google/sync`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(sync.status).toBe(200);

    const eventRequests = fake.requests.filter((request) => request.path.includes('/events'));
    expect(eventRequests.length).toBeGreaterThan(0);
    for (const request of eventRequests) {
      expect(request.body).not.toContain('attendees');
      expect(request.body).not.toContain('Helena');
      expect(request.body).not.toContain('helena@exemplo.com');
      expect(request.body).not.toContain('11987654321');
      expect(request.body).not.toContain('Casamento Secreto');
      expect(request.body).not.toContain('personIds');
    }
    const remote = fake.listEvents(PRIMARY)[0];
    expect(remote).toBeDefined();
    expect(remote?.['attendees']).toBeUndefined();
    expect(remote?.['summary']).toBe('Consulta');
    const detail = await readJson(
      await call(signed.app, `${API}/events/${text(createdEvent.id)}`, { cookie: signed.cookie }),
    );
    expect(detail.people).toHaveLength(1);
  });

  it('criar a pessoa sozinha não fala com o Google', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    fake.clearRequests();
    const person = await createPerson(signed, {
      name: 'Helena Prado',
      birthday: daysAhead(2),
      dates: [{ label: 'Casamento Secreto', month: 5, day: 3, yearly: true }],
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
    });
    expect(fake.countRequests()).toBe(0);
    expect(person.id).toBeTypeOf('string');
  });
});
