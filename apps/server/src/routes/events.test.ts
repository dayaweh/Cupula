import { afterEach, describe, expect, it } from 'vitest';
import {
  API,
  PASSWORD,
  call,
  cleanup,
  createHarness,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes HTTP de eventos (contrato da fase 2, seções 2.1, 2.2, 2.8, 2.10, 4.3, 5.2, 6.6 e
 * 9.3 C1).
 *
 * O foco é o que só a rota prova: criação de série, faixa da lista, janela do detalhe,
 * `409` com `details.currentRevision`, os três escopos (`this`, `following`, `all`), o
 * "duplicar este", os lembretes e a nota, `S9` (ocorrência fora da regra é `400` e não cria
 * exceção órfã) e `S6` (calendário, evento e página de outra conta são `404`).
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TZ = 'America/Sao_Paulo';
const DAY = 86_400_000;
const HOUR = 3_600_000;

async function createCalendar(signed: Signed, name = 'Pessoal'): Promise<string> {
  const response = await call(signed.app, `${API}/calendars`, {
    cookie: signed.cookie,
    json: { name, palette: 'blue' },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

interface EventBody {
  readonly [key: string]: unknown;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

async function createEvent(
  signed: Signed,
  calendarId: string,
  body: EventBody = {},
): Promise<Record<string, unknown>> {
  const startAt = typeof body.startAt === 'number' ? body.startAt : Date.now() + HOUR;
  const response = await call(signed.app, `${API}/events`, {
    cookie: signed.cookie,
    json: {
      calendarId,
      title: 'Consulta',
      allDay: false,
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: TZ,
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('eventos: criação, lista e detalhe', () => {
  it('cria evento com horário, lista na faixa e lê o detalhe', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12, 0, 0);
    const created = await createEvent(signed, calendarId, {
      title: 'Reunião',
      startAt,
      endAt: startAt + HOUR,
      location: 'Sala 2',
      description: 'Levar o relatório',
      linkUrl: 'https://exemplo.test/sala',
      reminderMinutes: [10, 60],
    });
    expect(created).toMatchObject({
      calendarId,
      title: 'Reunião',
      allDay: false,
      startAt,
      endAt: startAt + HOUR,
      startDate: null,
      endDate: null,
      timeZone: TZ,
      rrule: null,
      status: 'confirmed',
      revision: 1,
      pageId: null,
      location: 'Sala 2',
      reminderMinutes: [10, 60],
      exceptions: [],
    });

    const list = await readItems(
      await call(
        signed.app,
        `${API}/events?from=${Date.UTC(2026, 10, 1)}&to=${Date.UTC(2026, 11, 1)}`,
        { cookie: signed.cookie },
      ),
    );
    expect(list.map((item) => item.id)).toEqual([created.id]);

    // Fora da faixa, a lista não traz nada.
    expect(
      await readItems(
        await call(
          signed.app,
          `${API}/events?from=${Date.UTC(2026, 11, 1)}&to=${Date.UTC(2026, 11, 15)}`,
          { cookie: signed.cookie },
        ),
      ),
    ).toEqual([]);

    const detail = await readJson(
      await call(signed.app, `${API}/events/${text(created.id)}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ id: created.id, title: 'Reunião', revision: 1 });
  });

  it('cria evento de dia inteiro com as datas e deriva os instantes', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const created = await createEvent(signed, calendarId, {
      title: 'Feriado',
      allDay: true,
      startAt: undefined,
      endAt: undefined,
      startDate: '2026-11-20',
      endDate: '2026-11-21',
    });
    // 2026-11-20 00:00 em São Paulo (UTC−3).
    expect(created).toMatchObject({
      allDay: true,
      startDate: '2026-11-20',
      endDate: '2026-11-21',
      startAt: Date.UTC(2026, 10, 20, 3),
      endAt: Date.UTC(2026, 10, 22, 3),
    });
    // Dia inteiro com instantes é recusado (2.2).
    const invalid = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId,
        title: 'x',
        allDay: true,
        startAt: Date.UTC(2026, 10, 20, 3),
        endAt: Date.UTC(2026, 10, 21, 3),
        timeZone: TZ,
      },
    });
    expect(invalid.status).toBe(400);
  });

  it('recusa regra inválida, fuso fora da lista e calendário inexistente', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const base = {
      calendarId,
      title: 'x',
      allDay: false,
      startAt: Date.UTC(2026, 10, 20, 12),
      endAt: Date.UTC(2026, 10, 20, 13),
      timeZone: TZ,
    };
    for (const body of [
      { ...base, rrule: 'FREQ=MINUTELY' },
      { ...base, rrule: 'FREQ=DAILY;COUNT=3;UNTIL=20270101T000000Z' },
      { ...base, timeZone: '../../etc/passwd' },
      { ...base, linkUrl: 'javascript:alert(1)' },
    ]) {
      const response = await call(signed.app, `${API}/events`, {
        cookie: signed.cookie,
        json: body,
      });
      expect(response.status).toBe(400);
    }
    // Calendário que não existe nesta conta é 404 (6.6).
    const missingCalendar = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: { ...base, calendarId: MISSING_ID },
    });
    expect(missingCalendar.status).toBe(404);
  });

  it('lista filtra por calendário e pagina por cursor na ordem do início', async () => {
    const signed = await signedIn();
    const pessoal = await createCalendar(signed, 'Pessoal');
    const trabalho = await createCalendar(signed, 'Trabalho');
    const base = Date.UTC(2026, 10, 20, 12);
    const first = await createEvent(signed, pessoal, {
      title: 'Um',
      startAt: base,
      endAt: base + HOUR,
    });
    const second = await createEvent(signed, pessoal, {
      title: 'Dois',
      startAt: base + 2 * HOUR,
      endAt: base + 3 * HOUR,
    });
    await createEvent(signed, trabalho, {
      title: 'Trabalho',
      startAt: base + 4 * HOUR,
      endAt: base + 5 * HOUR,
    });

    const range = `from=${Date.UTC(2026, 10, 20)}&to=${Date.UTC(2026, 10, 21)}`;
    const mine = await readItems(
      await call(signed.app, `${API}/events?${range}&calendarId=${pessoal}`, {
        cookie: signed.cookie,
      }),
    );
    expect(mine.map((item) => item.title)).toEqual(['Um', 'Dois']);
    const ofWork = await readItems(
      await call(signed.app, `${API}/events?${range}&calendarId=${trabalho}`, {
        cookie: signed.cookie,
      }),
    );
    expect(ofWork.map((item) => item.title)).toEqual(['Trabalho']);

    // Cursor: a segunda página continua de onde a primeira parou.
    const page1 = await readJson(
      await call(signed.app, `${API}/events?${range}&calendarId=${pessoal}&limit=1`, {
        cookie: signed.cookie,
      }),
    );
    const page1Items = Array.isArray(page1.items) ? page1.items.map(record) : [];
    expect(page1Items.map((item) => item.id)).toEqual([first.id]);
    const cursor = text(page1.nextCursor);
    const page2 = await readJson(
      await call(
        signed.app,
        `${API}/events?${range}&calendarId=${pessoal}&limit=1&cursor=${encodeURIComponent(cursor)}`,
        { cookie: signed.cookie },
      ),
    );
    const page2Items = Array.isArray(page2.items) ? page2.items.map(record) : [];
    expect(page2Items.map((item) => item.id)).toEqual([second.id]);
    expect(page2.nextCursor).toBeNull();

    // Faixa invertida ou ausente é 400 (o serviço confere a janela).
    expect(
      (await call(signed.app, `${API}/events?from=${base}&to=${base}`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);
    expect((await call(signed.app, `${API}/events`, { cookie: signed.cookie })).status).toBe(400);
  });
});

describe('eventos: revisão e escopos', () => {
  it('409 com details.currentRevision e nada é sobrescrito', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const created = await createEvent(signed, calendarId);
    const id = text(created.id);

    const first = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Primeiro' },
    });
    expect(first.status).toBe(200);
    expect(await readJson(first)).toEqual({ eventId: id, revision: 2, split: null });

    const stale = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Segundo' },
    });
    expect(stale.status).toBe(409);
    const conflict = await readError(stale);
    expect(conflict.code).toBe('conflict');
    expect(conflict.details).toMatchObject({ currentRevision: 2 });

    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ title: 'Primeiro', revision: 2 });
  });

  it('"só este" grava a exceção e "este e os próximos" divide a série', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, {
      title: 'Semanal',
      startAt,
      endAt: startAt + HOUR,
      rrule: 'FREQ=WEEKLY',
    });
    const id = text(created.id);

    const onlyThis = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, scope: 'this', occurrence: startAt, title: 'Só esta' },
    });
    expect(onlyThis.status).toBe(200);
    expect(await readJson(onlyThis)).toEqual({ eventId: id, revision: 2, split: null });

    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail.exceptions).toMatchObject([
      { recurrenceAt: startAt, kind: 'override', title: 'Só esta' },
    ]);

    const followingStart = startAt + 7 * 24 * HOUR;
    const following = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: 2,
        scope: 'following',
        occurrence: followingStart,
        title: 'Daqui para a frente',
      },
    });
    expect(following.status).toBe(200);
    const split = await readJson(following);
    const splitInfo = record(split.split);
    const newEventId = text(splitInfo.newEventId);
    expect(split).toMatchObject({ eventId: newEventId, revision: 1 });
    expect(splitInfo.oldEventId).toBe(id);
    expect(newEventId).not.toBe(id);

    const newSeries = await readJson(
      await call(signed.app, `${API}/events/${newEventId}`, { cookie: signed.cookie }),
    );
    expect(newSeries).toMatchObject({
      title: 'Daqui para a frente',
      startAt: followingStart,
      revision: 1,
    });
  });

  it('S9: ocorrência fora da regra dá 400 e não cria exceção órfã', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, {
      title: 'Semanal',
      startAt,
      endAt: startAt + HOUR,
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });
    const id = text(created.id);
    // Uma segunda-feira não pertence à regra (sextas).
    const orphan = startAt + 3 * 24 * HOUR;

    for (const body of [
      { baseRevision: 1, scope: 'this', occurrence: orphan, title: 'Órfã' },
      { baseRevision: 1, scope: 'this', title: 'Sem ocorrência' },
    ]) {
      const response = await call(signed.app, `${API}/events/${id}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: body,
      });
      expect(response.status).toBe(400);
    }
    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail.exceptions).toEqual([]);
    // A revisão não subiu: nada foi gravado.
    expect(detail.revision).toBe(1);
  });

  it('S9/SEG-2-03: occurrence no extremo do timestamp é 400, não 500', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, {
      title: 'Diária',
      startAt,
      endAt: startAt + HOUR,
      rrule: 'FREQ=DAILY',
    });
    const id = text(created.id);
    // O maior instante aceito por `timestampSchema`: o horizonte de 50 anos do expansor
    // estouraria o `Date`. A rota responde 400, com o código do contrato.
    const response = await call(
      signed.app,
      `${API}/events/${id}?scope=this&occurrence=8640000000000000`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('validation_error');

    // E a série continua intacta.
    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail.exceptions).toEqual([]);
  });

  it('"todos" preserva as exceções e o detalhe confere a janela de 62 dias', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, {
      title: 'Diária',
      startAt,
      endAt: startAt + HOUR,
      rrule: 'FREQ=DAILY;COUNT=4',
    });
    const id = text(created.id);
    const occurrence = startAt + DAY;

    const onlyThis = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, scope: 'this', occurrence, title: 'Só esta' },
    });
    expect(onlyThis.status).toBe(200);

    // "Todos" altera a série e mantém a ocorrência alterada (2.10).
    const all = await call(signed.app, `${API}/events/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, scope: 'all', title: 'Todas as ocorrências' },
    });
    expect(all.status).toBe(200);
    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ title: 'Todas as ocorrências', revision: 3 });
    expect(detail.exceptions).toMatchObject([{ recurrenceAt: occurrence, title: 'Só esta' }]);

    // A janela do detalhe é a mesma de 62 dias; uma ponta só também é recusada.
    expect(
      (
        await call(signed.app, `${API}/events/${id}?from=${startAt}&to=${startAt + 63 * DAY}`, {
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(400);
    expect(
      (await call(signed.app, `${API}/events/${id}?from=${startAt}`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);
    const windowed = await readJson(
      await call(
        signed.app,
        `${API}/events/${id}?from=${startAt}&to=${startAt + 2 * DAY}&occurrence=${occurrence}`,
        { cookie: signed.cookie },
      ),
    );
    expect(windowed.exceptions).toMatchObject([{ recurrenceAt: occurrence }]);
  });

  it('apaga "só este", "este e os próximos" e a série toda', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, {
      title: 'Diária',
      startAt,
      endAt: startAt + HOUR,
      rrule: 'FREQ=DAILY',
    });
    const id = text(created.id);
    const firstOccurrence = startAt + DAY;
    const cut = startAt + 2 * DAY;

    // "Só este": exceção cancelada, série intacta.
    const onlyThis = await call(
      signed.app,
      `${API}/events/${id}?scope=this&occurrence=${firstOccurrence}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(onlyThis.status).toBe(200);
    expect(await readJson(onlyThis)).toEqual({ eventId: id, revision: 2, split: null });
    let detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail.exceptions).toMatchObject([{ recurrenceAt: firstOccurrence, kind: 'cancelled' }]);

    // "Este e os próximos": divide a série e a parte nova nasce excluída (2.10).
    const following = await call(
      signed.app,
      `${API}/events/${id}?scope=following&occurrence=${cut}`,
      {
        method: 'DELETE',
        cookie: signed.cookie,
      },
    );
    expect(following.status).toBe(200);
    const result = await readJson(following);
    const split = record(result.split);
    const newEventId = text(split.newEventId);
    expect(result).toMatchObject({ eventId: id, split: { oldEventId: id, newEventId } });
    expect(
      (await call(signed.app, `${API}/events/${newEventId}`, { cookie: signed.cookie })).status,
    ).toBe(404);
    detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(text(detail.rrule)).toContain('UNTIL');
    expect(detail.exceptions).toMatchObject([{ recurrenceAt: firstOccurrence }]);

    // "Todos": a série inteira sai, e a lista da faixa fica vazia.
    const all = await call(signed.app, `${API}/events/${id}?scope=all`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(all.status).toBe(200);
    expect(await readJson(all)).toMatchObject({ eventId: id, split: null });
    expect((await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );
    expect(
      await readItems(
        await call(signed.app, `${API}/events?from=${startAt}&to=${startAt + 4 * DAY}`, {
          cookie: signed.cookie,
        }),
      ),
    ).toEqual([]);
  });

  it('move preserva a duração e duplicar cria evento único', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, { startAt, endAt: startAt + HOUR });
    const id = text(created.id);

    const moved = await call(signed.app, `${API}/events/${id}/move`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 1, start: startAt + 2 * HOUR, end: startAt + 3 * HOUR },
    });
    expect(moved.status).toBe(200);
    expect(await readJson(moved)).toMatchObject({ eventId: id, revision: 2 });
    const detail = await readJson(
      await call(signed.app, `${API}/events/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ startAt: startAt + 2 * HOUR, endAt: startAt + 3 * HOUR });

    const duplicated = await call(signed.app, `${API}/events/${id}/duplicate`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { occurrence: startAt + 2 * HOUR },
    });
    expect(duplicated.status).toBe(201);
    const copy = await readJson(duplicated);
    expect(copy.id).not.toBe(id);
    expect(copy).toMatchObject({ rrule: null, startAt: startAt + 2 * HOUR, revision: 1 });
  });

  it('lembretes e nota do evento; escopo por ocorrência exige occurrence na query', async () => {
    const signed = await signedIn();
    const calendarId = await createCalendar(signed);
    const startAt = Date.UTC(2026, 10, 20, 12);
    const created = await createEvent(signed, calendarId, { startAt, endAt: startAt + HOUR });
    const id = text(created.id);

    const reminders = await call(signed.app, `${API}/events/${id}/reminders`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { minutes: [10, 60] },
    });
    expect(reminders.status).toBe(200);
    expect(await readJson(reminders)).toMatchObject({ reminderMinutes: [10, 60] });
    // Mais de três offsets é recusado.
    expect(
      (
        await call(signed.app, `${API}/events/${id}/reminders`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { minutes: [1, 2, 3, 4] },
        })
      ).status,
    ).toBe(400);

    const page = await call(signed.app, `${API}/pages`, {
      cookie: signed.cookie,
      json: { title: 'Nota do evento' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const linked = await call(signed.app, `${API}/events/${id}/page`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { pageId },
    });
    expect(linked.status).toBe(200);
    expect(await readJson(linked)).toMatchObject({ pageId });

    // Apagar "só este" sem a ocorrência é recusado pelo schema.
    const missingOccurrence = await call(signed.app, `${API}/events/${id}?scope=this`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(missingOccurrence.status).toBe(400);
  });
});

describe('eventos: isolamento por usuário (S6)', () => {
  async function foreignIds(): Promise<{ calendarId: string; eventId: string; pageId: string }> {
    const other = createHarness();
    const grant = await other.vault.setup(PASSWORD);
    const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
    const calendar = other.vault.services.calendars.create(ctx, {
      name: 'De outra pessoa',
      palette: 'red',
    });
    const startAt = Date.UTC(2026, 10, 20, 12);
    const event = other.vault.services.events.create(ctx, {
      calendarId: calendar.id,
      title: 'De outra pessoa',
      allDay: false,
      startAt,
      endAt: startAt + HOUR,
      timeZone: TZ,
    });
    const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
    other.vault.close();
    return { calendarId: calendar.id, eventId: event.id, pageId: page.id };
  }

  it('calendário, evento e página de outra conta são 404', async () => {
    const signed = await signedIn();
    const ownCalendar = await createCalendar(signed);
    const created = await createEvent(signed, ownCalendar);
    const id = text(created.id);
    const foreign = await foreignIds();

    for (const response of [
      await call(signed.app, `${API}/events`, {
        cookie: signed.cookie,
        json: {
          calendarId: foreign.calendarId,
          title: 'x',
          allDay: false,
          startAt: Date.UTC(2026, 10, 20, 12),
          endAt: Date.UTC(2026, 10, 20, 13),
          timeZone: TZ,
        },
      }),
      await call(signed.app, `${API}/events/${foreign.eventId}`, { cookie: signed.cookie }),
      await call(signed.app, `${API}/events/${foreign.eventId}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { baseRevision: 1, title: 'x' },
      }),
      await call(signed.app, `${API}/events/${foreign.eventId}?scope=all`, {
        method: 'DELETE',
        cookie: signed.cookie,
      }),
      await call(signed.app, `${API}/events/${id}/page`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { pageId: foreign.pageId },
      }),
      await call(
        signed.app,
        `${API}/events?from=${Date.UTC(2026, 10, 1)}&to=${Date.UTC(2026, 11, 1)}&calendarId=${foreign.calendarId}`,
        { cookie: signed.cookie },
      ),
      await call(signed.app, `${API}/events/${MISSING_ID}`, { cookie: signed.cookie }),
    ]) {
      expect(response.status).toBe(404);
      expect((await readError(response)).code).toBe('not_found');
    }
  });
});
