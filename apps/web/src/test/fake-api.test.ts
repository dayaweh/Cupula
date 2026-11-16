import { describe, expect, it } from 'vitest';
import { FakeApi } from './fake-api.ts';

/*
 * Fidelidade do duplo de testes ao servidor (REV-2-06, contrato da fase 2, seções 2.8, 2.10
 * e 5.2).
 *
 * O duplo existia aceitando o que o servidor recusa — `pageId`, `reminderMinutes`,
 * `calendarId` e `rrule` em `scope=this` — e não subia a revisão da série na escrita da
 * exceção. Foi assim que o REV-2-01 (a edição "só este" sempre `400`) passou pelos testes de
 * tela. Estes casos comparam o duplo com o que `packages/domain` e `apps/server` fazem:
 * `apps/server/src/routes/events.test.ts` ("só este" grava a exceção e devolve `revision: 2`).
 */

const HOUR = 3_600_000;

function request(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function series(api: FakeApi) {
  const calendar = api.addCalendar('Pessoal');
  const start = Date.UTC(2026, 10, 20, 12);
  const event = api.addEvent({
    calendarId: calendar.id,
    title: 'Semanal',
    startAt: start,
    endAt: start + HOUR,
    rrule: 'FREQ=WEEKLY',
  });
  return { calendar, start, event };
}

describe('fake-api: escopo "só este" como o servidor (REV-2-06)', () => {
  it.each([
    ['pageId', { pageId: null }],
    ['reminderMinutes', { reminderMinutes: [10] }],
    ['calendarId', { calendarId: '0199c0de-0000-7000-8000-0000000000ff' }],
    ['rrule', { rrule: 'FREQ=DAILY' }],
  ])('recusa %s no PATCH com scope=this e não grava a exceção', async (_field, extra) => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Só esta',
      ...extra,
    });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe('Este campo é da série; altere com o escopo "todos".');
    // Nada foi gravado: a exceção não nasce e a revisão não sobe.
    expect(api.eventExceptions).toEqual([]);
    expect(api.events[0]?.revision).toBe(1);
  });

  it('grava a exceção com os campos que ela aceita e sobe a revisão da série', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Só esta',
      location: 'Sala 2',
    });

    expect(response.status).toBe(200);
    // O servidor devolve `revision: 2` (bumpRevision em writeOccurrenceThis).
    expect(await response.json()).toEqual({ eventId: event.id, revision: 2, split: null });
    expect(api.eventExceptions[0]).toMatchObject({ recurrenceAt: start, title: 'Só esta' });
    expect(api.events[0]?.revision).toBe(2);
  });

  it('recusa revisão errada com 409 e não sobrescreve nada', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      scope: 'this',
      occurrence: start,
      title: 'Primeira',
    });

    const stale = await request('PATCH', `/events/${event.id}`, {
      baseRevision: 1,
      title: 'Segunda',
    });
    expect(stale.status).toBe(409);
    const details = (await stale.json()) as { error: { details: { currentRevision: number } } };
    expect(details.error.details.currentRevision).toBe(2);
    expect(api.events[0]?.title).toBe('Semanal');
  });

  it('apagar "só este" grava a exceção cancelada e sobe a revisão', async () => {
    const api = new FakeApi().install();
    const { start, event } = series(api);

    const response = await request('DELETE', `/events/${event.id}?scope=this&occurrence=${start}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ eventId: event.id, revision: 2, split: null });
    expect(api.eventExceptions[0]).toMatchObject({ recurrenceAt: start, kind: 'cancelled' });
  });
});

describe('fake-api: primeiro uso como o servidor (REV-2-02)', () => {
  it('GET /calendars de cofre vazio cria "Pessoal" padrão, uma vez só', async () => {
    const api = new FakeApi().install();

    const response = await request('GET', '/calendars');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { name: string; isDefault: boolean; palette: string }[];
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ name: 'Pessoal', isDefault: true, palette: 'blue' });

    // Idempotente: a segunda leitura de `ensureDefault` não cria outro "Pessoal".
    const again = (await (await request('GET', '/calendars')).json()) as { items: unknown[] };
    expect(again.items).toHaveLength(1);
    expect(api.calendars).toHaveLength(1);
  });
});
