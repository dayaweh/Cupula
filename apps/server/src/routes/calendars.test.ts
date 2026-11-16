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
 * Testes HTTP de calendários (contrato da fase 2, seções 2.3, 4.2, 5.2 e 9.3 C1).
 *
 * A aplicação é a de `createApp`, com todas as proteções da fase 0 e as rotas da fase 2
 * registradas. O foco é o que só a rota prova: a lista curta, o padrão único, a recusa de
 * apagar calendário com evento (`409` com a contagem), a reordenação que exige o conjunto
 * exato e o isolamento por usuário.
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

async function createCalendar(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/calendars`, {
    cookie: signed.cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('calendários: CRUD e padrão', () => {
  it('cofre novo: GET /calendars já devolve "Pessoal" e o primeiro evento nasce nele (REV-2-02)', async () => {
    const signed = await signedIn();
    const list = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: 'Pessoal',
      palette: 'blue',
      isDefault: true,
      position: 0,
    });

    const startAt = Date.now() + 3_600_000;
    const created = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId: text(list[0]?.id),
        title: 'Primeiro evento',
        allDay: false,
        startAt,
        endAt: startAt + 1_800_000,
        timeZone: 'America/Sao_Paulo',
      },
    });
    expect(created.status).toBe(201);
  });

  it('cria, lista em ordem, altera e exclui um calendário vazio', async () => {
    const signed = await signedIn();
    // O cofre já nasce com "Pessoal" padrão (REV-2-02); o teste acrescenta outro.
    const [pessoal] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    if (pessoal === undefined) {
      throw new Error('o cofre deveria nascer com um calendário');
    }
    expect(pessoal).toMatchObject({
      name: 'Pessoal',
      palette: 'blue',
      position: 0,
      isVisible: true,
      isDefault: true,
      origin: 'local',
      googleCalendarId: null,
    });

    const trabalho = await createCalendar(signed, { name: 'Trabalho', palette: 'green' });
    expect(trabalho).toMatchObject({ position: 1, isDefault: false });

    const list = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    expect(list.map((item) => item.name)).toEqual(['Pessoal', 'Trabalho']);

    const id = text(trabalho.id);
    const updated = await call(signed.app, `${API}/calendars/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { name: 'Trabalho e estudos', palette: 'violet', isVisible: false },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      id,
      name: 'Trabalho e estudos',
      palette: 'violet',
      isVisible: false,
      isDefault: false,
    });

    // Nome vazio e paleta fora da lista são recusados antes do serviço.
    expect(
      (
        await call(signed.app, `${API}/calendars/${id}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { name: '   ' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/calendars/${id}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { palette: 'roxo' },
        })
      ).status,
    ).toBe(400);

    const removed = await call(signed.app, `${API}/calendars/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true, events: 0 });
    expect(
      await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie })),
    ).toHaveLength(1);
  });

  it('trocar o padrão desmarca o anterior, e a reordenação exige o conjunto exato', async () => {
    const signed = await signedIn();
    const [first] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    if (first === undefined) {
      throw new Error('o cofre deveria nascer com um calendário');
    }
    const second = await createCalendar(signed, { name: 'Casa', palette: 'teal' });

    const patched = await call(signed.app, `${API}/calendars/${text(second.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { isDefault: true },
    });
    expect(patched.status).toBe(200);
    const list = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    expect(list.filter((item) => item.isDefault === true).map((item) => item.id)).toEqual([
      second.id,
    ]);

    const reordered = await call(signed.app, `${API}/calendars/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [text(second.id), text(first.id)] },
    });
    expect(reordered.status).toBe(200);
    expect((await readItems(reordered)).map((item) => [item.name, item.position])).toEqual([
      ['Casa', 0],
      ['Pessoal', 1],
    ]);

    // Faltando um calendário, repetido ou com id alheio, a ordem é recusada e nada muda.
    for (const ids of [
      [text(second.id)],
      [text(second.id), text(second.id)],
      [text(second.id), text(first.id), MISSING_ID],
    ]) {
      const response = await call(signed.app, `${API}/calendars/order`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { ids },
      });
      expect(response.status).toBe(400);
    }
    expect(
      (await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }))).map(
        (item) => item.name,
      ),
    ).toEqual(['Casa', 'Pessoal']);
  });

  it('recusa apagar calendário com evento, informando a contagem (409)', async () => {
    const signed = await signedIn();
    const calendar = await createCalendar(signed, { name: 'Agenda', palette: 'amber' });
    const calendarId = text(calendar.id);
    const startAt = Date.now() + 3_600_000;
    const created = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId,
        title: 'Dentista',
        allDay: false,
        startAt,
        endAt: startAt + 1_800_000,
        timeZone: 'America/Sao_Paulo',
      },
    });
    expect(created.status).toBe(201);

    const blocked = await call(signed.app, `${API}/calendars/${calendarId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(blocked.status).toBe(409);
    const error = await readError(blocked);
    expect(error.code).toBe('conflict');
    expect(error.details).toMatchObject({ events: 1 });

    // O calendário continua lá (junto do "Pessoal" da abertura do cofre).
    expect(
      (await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }))).map(
        (item) => item.id,
      ),
    ).toContain(calendarId);
  });

  it('id inexistente dá 404; sem sessão dá 401', async () => {
    const signed = await signedIn();
    const missing = await call(signed.app, `${API}/calendars/${MISSING_ID}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { name: 'x' },
    });
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');

    expect((await call(signed.app, `${API}/calendars`)).status).toBe(401);
    expect(
      (await call(signed.app, `${API}/calendars`, { json: { name: 'x', palette: 'blue' } })).status,
    ).toBe(401);
  });
});

describe('calendários: teto e isolamento por usuário (S6)', () => {
  it('recusa o 21º calendário com 409 e mantém os 20 primeiros', async () => {
    const signed = await signedIn();
    // O cofre já nasce com "Pessoal" (REV-2-02); cabem mais 19.
    for (let index = 0; index < 19; index += 1) {
      await createCalendar(signed, { name: `Calendário ${index}`, palette: 'blue' });
    }
    const extra = await call(signed.app, `${API}/calendars`, {
      cookie: signed.cookie,
      json: { name: 'Vinte e um', palette: 'red' },
    });
    expect(extra.status).toBe(409);
    expect((await readError(extra)).code).toBe('conflict');
    expect(
      await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie })),
    ).toHaveLength(20);
  });

  it('calendário de outra conta dá 404 e não entra na ordem', async () => {
    const other = createHarness();
    const grant = await other.vault.setup(PASSWORD);
    const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
    const foreign = other.vault.services.calendars.create(ctx, {
      name: 'De outra pessoa',
      palette: 'red',
    });
    other.vault.close();

    const signed = await signedIn();
    const [own] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    if (own === undefined) {
      throw new Error('o cofre deveria nascer com um calendário');
    }
    for (const response of [
      await call(signed.app, `${API}/calendars/${foreign.id}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { name: 'Invadido' },
      }),
      await call(signed.app, `${API}/calendars/${foreign.id}`, {
        method: 'DELETE',
        cookie: signed.cookie,
      }),
    ]) {
      expect(response.status).toBe(404);
      expect((await readError(response)).code).toBe('not_found');
    }

    // A ordem é exatamente o conjunto do usuário: id alheio é 400 e nada muda.
    const order = await call(signed.app, `${API}/calendars/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [text(own.id), foreign.id] },
    });
    expect(order.status).toBe(400);
    expect(
      (await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }))).map(
        (item) => item.id,
      ),
    ).toEqual([own.id]);
  });
});
