import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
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
 * Testes HTTP dos hábitos (contrato da fase 4, seções 4.2, 5.1 e 6).
 *
 * Cobre o que só a rota prova: a lista com e sem arquivados, `/habits/today` com e sem
 * `day`, `/habits/order` antes de `/habits/{id}`, o registro do dia (absoluto, incremento e
 * zerar), as estatísticas, o `409` de revisão e de teto, e as recusas de 6.6 — número não
 * finito, dia inexistente e futuro, campo calculado na entrada, referência de outro
 * usuário (404) e ausência de sessão ou de CSRF.
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';

function today(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

function daysFromToday(days: number): string {
  return formatDay(Date.now() + days * 86_400_000, TIME_ZONE);
}

/** Dia da semana de um `AAAA-MM-DD` (0 = domingo), sem depender do fuso do processo. */
function weekdayOf(day: string): number {
  return new Date(`${day}T12:00:00.000Z`).getUTCDay();
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

interface ForeignHabit {
  readonly habitId: string;
  readonly lifeAreaId: string;
  readonly pageId: string;
}

/**
 * Hábito, área e nota de outro usuário, no padrão de `routines.test.ts`: outro cofre cria
 * os registros e é fechado. Daqui são ids válidos que não existem nesta conta.
 */
async function foreignHabit(): Promise<ForeignHabit> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const habit = other.vault.services.habits.create(ctx, {
    title: 'Hábito de outra pessoa',
    kind: 'quantity',
    target: 2,
    unit: 'L',
    frequency: 'daily',
  });
  const [area] = other.vault.services.lifeAreas.list(ctx).items;
  if (area === undefined) {
    throw new Error('Esperava uma área da vida no outro cofre.');
  }
  const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  other.vault.close();
  return { habitId: habit.id, lifeAreaId: area.id, pageId: page.id };
}

async function createHabit(
  signed: Signed,
  body: Readonly<Record<string, unknown>> = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/habits`, {
    cookie: signed.cookie,
    json: {
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

/** Corpo de hábito de caixa: sem meta, unidade nem incremento (3.1). */
const CHECK_BODY = { kind: 'check', target: null, unit: null, step: null, frequency: 'daily' };

describe('hábitos: CRUD, lista e ordem', () => {
  it('cria, lista, lê, altera com revisão, arquiva, desarquiva e exclui', async () => {
    const signed = await signedIn();
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const areaId = text(area?.id);
    const created = await createHabit(signed, {
      icon: '💧',
      lifeAreaId: areaId,
      reminderTime: '08:30',
    });
    expect(created).toMatchObject({
      title: 'Beber água',
      icon: '💧',
      lifeAreaId: areaId,
      kind: 'quantity',
      target: 3,
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
      daysOfWeek: null,
      timesPerWeek: null,
      reminderTime: '08:30',
      startDay: today(),
      archivedAt: null,
      pageId: null,
      position: 0,
      revision: 1,
    });
    const id = text(created.id);

    expect(
      await readItems(await call(signed.app, `${API}/habits`, { cookie: signed.cookie })),
    ).toHaveLength(1);
    expect(
      await readJson(await call(signed.app, `${API}/habits/${id}`, { cookie: signed.cookie })),
    ).toMatchObject({ id });

    const updated = await call(signed.app, `${API}/habits/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Beber água e chá', target: 3.5 },
    });
    expect(await readJson(updated)).toMatchObject({
      title: 'Beber água e chá',
      target: 3.5,
      revision: 2,
    });

    // Revisão velha não grava nada (2.8).
    const stale = await call(signed.app, `${API}/habits/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Outro título' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 2 });

    const archived = await call(signed.app, `${API}/habits/${id}/archive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(archived.status).toBe(200);
    expect((await readJson(archived)).archivedAt).toBeTypeOf('number');
    expect(
      await readItems(await call(signed.app, `${API}/habits`, { cookie: signed.cookie })),
    ).toHaveLength(0);
    expect(
      await readItems(
        await call(signed.app, `${API}/habits?archived=true`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(1);

    const unarchived = await call(signed.app, `${API}/habits/${id}/unarchive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect((await readJson(unarchived)).archivedAt).toBeNull();

    const removed = await call(signed.app, `${API}/habits/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect((await call(signed.app, `${API}/habits/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );
  });

  it('reordena pela rota própria e recusa id que não é hábito vivo', async () => {
    const signed = await signedIn();
    const first = await createHabit(signed, { title: 'Primeiro' });
    const second = await createHabit(signed, { title: 'Segundo' });
    const firstId = text(first.id);
    const secondId = text(second.id);

    const ordered = await call(signed.app, `${API}/habits/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [secondId, firstId] },
    });
    expect(ordered.status).toBe(200);
    expect((await readItems(ordered)).map((habit) => text(habit.id))).toEqual([secondId, firstId]);

    const ghost = await call(signed.app, `${API}/habits/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [MISSING_ID] },
    });
    expect(ghost.status).toBe(404);

    const repeated = await call(signed.app, `${API}/habits/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [firstId, firstId] },
    });
    expect(repeated.status).toBe(400);
    expect((await readError(repeated)).code).toBe('validation_error');
  });

  it('/habits/today vem antes de {id} e devolve só os hábitos agendados no dia', async () => {
    const signed = await signedIn();
    const day = today();
    const otherWeekday = (weekdayOf(day) + 1) % 7;
    const everyDay = await createHabit(signed, { title: 'Todo dia' });
    await createHabit(signed, {
      title: 'Outro dia',
      ...CHECK_BODY,
      frequency: 'weekdays',
      daysOfWeek: [otherWeekday],
    });

    const response = await call(signed.app, `${API}/habits/today`, { cookie: signed.cookie });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    expect(body).toMatchObject({ day });
    const items = listOf(body.items);
    expect(items.map((item) => text(item.habitId))).toEqual([text(everyDay.id)]);
    expect(items[0]).toMatchObject({ value: 0, target: 3, done: false, week: { done: 0 } });
    // A meta da semana conta só os dias agendados que ainda cabem nela (2.5).
    const weekTarget = record(items[0]?.week).target;
    if (typeof weekTarget !== 'number') {
      throw new Error('Esperava a meta da semana.');
    }
    expect(weekTarget).toBeGreaterThanOrEqual(1);

    // O dia pode ser pedido explicitamente.
    const explicit = await call(signed.app, `${API}/habits/today?day=${day}`, {
      cookie: signed.cookie,
    });
    expect((await readJson(explicit)).day).toBe(day);

    // Dia que não existe no calendário é recusado antes do serviço.
    expect(
      (await call(signed.app, `${API}/habits/today?day=2026-02-30`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);

    // Dia futuro também é recusado na leitura (SEG-4-05), como já era na escrita.
    const futureResponse = await call(signed.app, `${API}/habits/today?day=${daysFromToday(1)}`, {
      cookie: signed.cookie,
    });
    expect(futureResponse.status).toBe(400);
    expect((await readError(futureResponse)).code).toBe('validation_error');
  });
});

describe('hábitos: registro do dia (2.3 e 6.6)', () => {
  it('define, incrementa, soma em paralelo e zera o dia', async () => {
    const signed = await signedIn();
    const day = today();
    const habit = await createHabit(signed);
    const id = text(habit.id);

    const set = await call(signed.app, `${API}/habits/${id}/logs/${day}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 1.5 },
    });
    expect(set.status).toBe(200);
    expect(await readJson(set)).toMatchObject({
      habitId: id,
      day,
      value: 1.5,
      target: 3,
      done: false,
    });

    const increment = await call(signed.app, `${API}/habits/${id}/logs/${day}/increment`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { delta: 0.25 },
    });
    expect(await readJson(increment)).toMatchObject({ value: 1.75, done: false });

    // Dois toques em duas abas somam os dois: o incremento é soma no banco, não leitura e
    // gravação na rota (2.3).
    const [left, right] = await Promise.all([
      call(signed.app, `${API}/habits/${id}/logs/${day}/increment`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { delta: 0.5 },
      }),
      call(signed.app, `${API}/habits/${id}/logs/${day}/increment`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { delta: 0.75 },
      }),
    ]);
    expect([left.status, right.status]).toEqual([200, 200]);

    const todayResponse = await call(signed.app, `${API}/habits/today`, {
      cookie: signed.cookie,
    });
    const [item] = listOf((await readJson(todayResponse)).items);
    expect(item).toMatchObject({ habitId: id, value: 3, done: true });

    const cleared = await call(signed.app, `${API}/habits/${id}/logs/${day}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(await readJson(cleared)).toMatchObject({ value: 0, done: false });
  });

  it('hábito de caixa cumpre com 1 e aceita desmarcar', async () => {
    const signed = await signedIn();
    const day = today();
    const habit = await createHabit(signed, { title: 'Alongar', ...CHECK_BODY });
    const id = text(habit.id);

    const checked = await call(signed.app, `${API}/habits/${id}/logs/${day}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 1 },
    });
    expect(await readJson(checked)).toMatchObject({ value: 1, target: null, done: true });

    const unchecked = await call(signed.app, `${API}/habits/${id}/logs/${day}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 0 },
    });
    expect(await readJson(unchecked)).toMatchObject({ value: 0, done: false });
  });

  it('caixa recusa valor diferente de 0/1 e o incremento limita a [0,1] (REV-4-09)', async () => {
    const signed = await signedIn();
    const day = today();
    const habit = await createHabit(signed, { title: 'Alongar', ...CHECK_BODY });
    const id = text(habit.id);

    // 2 e 0,5 não são estados de caixa (2.3); o schema aceita os dois, então quem recusa é
    // o serviço, que vê o tipo do hábito.
    for (const value of [2, 0.5, 1_000_000]) {
      const rejected = await call(signed.app, `${API}/habits/${id}/logs/${day}`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { value },
      });
      expect(rejected.status).toBe(400);
      expect((await readError(rejected)).code).toBe('validation_error');
    }

    const increment = await call(signed.app, `${API}/habits/${id}/logs/${day}/increment`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { delta: 5 },
    });
    expect(await readJson(increment)).toMatchObject({ value: 1, done: true });

    const back = await call(signed.app, `${API}/habits/${id}/logs/${day}/increment`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { delta: -5 },
    });
    expect(await readJson(back)).toMatchObject({ value: 0, done: false });
  });

  it('recusa dia inexistente, futuro e anterior ao início', async () => {
    const signed = await signedIn();
    const habit = await createHabit(signed);
    const id = text(habit.id);

    const impossible = await call(signed.app, `${API}/habits/${id}/logs/2026-02-30`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 1 },
    });
    expect(impossible.status).toBe(400);
    expect((await readError(impossible)).code).toBe('validation_error');

    const future = await call(signed.app, `${API}/habits/${id}/logs/${daysFromToday(1)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 1 },
    });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('validation_error');

    const beforeStart = await call(signed.app, `${API}/habits/${id}/logs/${daysFromToday(-1)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 1 },
    });
    expect(beforeStart.status).toBe(400);

    const futureIncrement = await call(
      signed.app,
      `${API}/habits/${id}/logs/${daysFromToday(2)}/increment`,
      { method: 'POST', cookie: signed.cookie, json: { delta: 0.25 } },
    );
    expect(futureIncrement.status).toBe(400);
  });
});

describe('hábitos: estatísticas', () => {
  it('devolve calor, sequência, período, série e comparação', async () => {
    const signed = await signedIn();
    const habit = await createHabit(signed);
    const id = text(habit.id);
    await call(signed.app, `${API}/habits/${id}/logs/${today()}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 2 },
    });

    const response = await call(
      signed.app,
      `${API}/habits/${id}/stats?from=${daysFromToday(-13)}&to=${today()}&bucket=week`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(200);
    const stats = await readJson(response);
    expect(stats).toMatchObject({
      habitId: id,
      from: daysFromToday(-13),
      to: today(),
      bucket: 'week',
      streak: { unit: 'day', current: 0, best: 0 },
    });
    expect(listOf(stats.heatmap).length).toBeGreaterThan(0);
    // O hábito começou hoje: só hoje é dia agendado no período (2.5).
    expect(stats.period).toMatchObject({ value: 2, done: 0, scheduled: 1 });
    // As taxas de semana, mês e ano correntes vêm calculadas do servidor (2.5 e 5.1).
    const rates = record(stats.rates);
    expect(record(rates.week)).toMatchObject({
      from: daysFromToday(-weekdayOf(today())),
      to: today(),
      scheduled: 1,
      done: 0,
      rate: 0,
    });
    expect(record(rates.month)['to']).toBe(today());
    expect(record(rates.year)['to']).toBe(today());
    expect(listOf(stats.series).length).toBeGreaterThan(0);

    // A janela é obrigatória e cabe em três anos (6.3).
    expect(
      (await call(signed.app, `${API}/habits/${id}/stats`, { cookie: signed.cookie })).status,
    ).toBe(400);
    expect(
      (
        await call(
          signed.app,
          `${API}/habits/${id}/stats?from=${daysFromToday(-1_100)}&to=${today()}`,
          { cookie: signed.cookie },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          signed.app,
          `${API}/habits/${id}/stats?from=${today()}&to=${daysFromToday(-1)}`,
          { cookie: signed.cookie },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          signed.app,
          `${API}/habits/${id}/stats?from=${daysFromToday(-1)}&to=${today()}&bucket=hour`,
          { cookie: signed.cookie },
        )
      ).status,
    ).toBe(400);
  });
});

describe('hábitos: validação, teto e referência alheia (6.1, 6.3 e 6.6)', () => {
  it('recusa número não finito, notação absurda e campo calculado na entrada', async () => {
    const signed = await signedIn();
    const habit = await createHabit(signed);
    const id = text(habit.id);

    // `1e400` vira `Infinity` no JSON e é recusado antes do serviço (6.1).
    const infinite = await call(signed.app, `${API}/habits/${id}/logs/${today()}`, {
      method: 'PUT',
      cookie: signed.cookie,
      body: '{"value":1e400}',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(infinite.status).toBe(400);
    expect((await readError(infinite)).code).toBe('validation_error');

    const notANumber = await call(signed.app, `${API}/habits/${id}/logs/${today()}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 'NaN' },
    });
    expect(notANumber.status).toBe(400);

    const absurd = await call(signed.app, `${API}/habits/${id}/logs/${today()}/increment`, {
      method: 'POST',
      cookie: signed.cookie,
      body: '{"delta":1e999}',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(absurd.status).toBe(400);

    // Sequência, cumprido e revisão são cálculo: não entram pela porta da frente.
    for (const extra of [
      { value: 1, streak: 3 },
      { value: 1, done: true },
      { value: 1, revision: 2 },
    ]) {
      const rejected = await call(signed.app, `${API}/habits/${id}/logs/${today()}`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: extra,
      });
      expect(rejected.status).toBe(400);
    }
    expect(
      (
        await call(signed.app, `${API}/habits`, {
          cookie: signed.cookie,
          json: { title: 'Com cálculo', ...CHECK_BODY, streak: 4 },
        })
      ).status,
    ).toBe(400);

    // Piso do dia de início (SEG-4-01): `0100-01-01` faria a estatística varrer 700 mil dias.
    const ancient = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Desde 0100', ...CHECK_BODY, startDay: '0100-01-01' },
    });
    expect(ancient.status).toBe(400);
    expect((await readError(ancient)).code).toBe('validation_error');
  });

  it('recusa o 101º hábito ativo com 409 (6.3)', async () => {
    const signed = await signedIn();
    for (let index = 0; index < 100; index += 1) {
      await createHabit(signed, { title: `Hábito ${String(index)}` });
    }
    const extra = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Cento e um', ...CHECK_BODY },
    });
    expect(extra.status).toBe(409);
    expect((await readError(extra)).code).toBe('conflict');
    expect(
      await readItems(await call(signed.app, `${API}/habits`, { cookie: signed.cookie })),
    ).toHaveLength(100);
  });

  it('referência de outro usuário responde 404 em toda rota de hábito (6.2)', async () => {
    const foreign = await foreignHabit();
    const signed = await signedIn();

    const withArea = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Área alheia', ...CHECK_BODY, lifeAreaId: foreign.lifeAreaId },
    });
    expect(withArea.status).toBe(404);
    expect((await readError(withArea)).code).toBe('not_found');

    const withPage = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Nota alheia', ...CHECK_BODY, pageId: foreign.pageId },
    });
    expect(withPage.status).toBe(404);

    const id = foreign.habitId;
    const day = today();
    const requests: readonly (readonly [string, string, unknown?])[] = [
      ['GET', `/habits/${id}`],
      ['PATCH', `/habits/${id}`, { baseRevision: 1, title: 'Nada' }],
      ['DELETE', `/habits/${id}`],
      ['POST', `/habits/${id}/archive`],
      ['POST', `/habits/${id}/unarchive`],
      ['PUT', `/habits/${id}/logs/${day}`, { value: 1 }],
      ['POST', `/habits/${id}/logs/${day}/increment`, { delta: 1 }],
      ['DELETE', `/habits/${id}/logs/${day}`],
      ['GET', `/habits/${id}/stats?from=${daysFromToday(-7)}&to=${day}`],
    ];
    for (const [method, path, json] of requests) {
      const response = await call(signed.app, `${API}${path}`, {
        method,
        cookie: signed.cookie,
        ...(json === undefined ? {} : { json }),
      });
      expect([path, response.status]).toEqual([path, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }

    expect(
      (
        await call(signed.app, `${API}/habits/order`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { ids: [id] },
        })
      ).status,
    ).toBe(404);
  });

  it('sem sessão dá 401 e sem CSRF dá 403, como as outras rotas', async () => {
    const signed = await signedIn();
    expect((await call(signed.app, `${API}/habits`)).status).toBe(401);
    expect((await call(signed.app, `${API}/habits/today`)).status).toBe(401);
    const withoutCsrf = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Sem CSRF', ...CHECK_BODY },
      headers: { 'X-Cupula-Request': null },
    });
    expect(withoutCsrf.status).toBe(403);
    const withoutOrigin = await call(signed.app, `${API}/habits`, {
      cookie: signed.cookie,
      json: { title: 'Sem origem', ...CHECK_BODY },
      headers: { Origin: null },
    });
    expect(withoutOrigin.status).toBe(403);
  });
});
