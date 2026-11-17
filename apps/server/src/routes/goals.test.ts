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
 * Testes HTTP das metas (contrato da fase 4, seções 4.3, 5.2 e 6).
 *
 * Cobre o que só a rota prova: a lista com progresso resumido e filtro de status, o
 * detalhe com marcos e registros, `POST .../complete` e `/reopen`, os check-ins manuais, a
 * fonte `habit`, a ordem das metas e dos marcos, o `409` de revisão e de teto, e as recusas
 * de 6.6 — número não finito, dia inválido e futuro, campo calculado na entrada e
 * referência de outro usuário (404).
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

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

async function createGoal(
  signed: Signed,
  body: Readonly<Record<string, unknown>> = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/goals`, {
    cookie: signed.cookie,
    json: {
      title: 'Ler 600 páginas',
      kind: 'numeric',
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
      startDay: today(),
      dueDay: daysFromToday(30),
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

interface ForeignGoal {
  readonly lifeAreaId: string;
  readonly habitId: string;
  readonly pageId: string;
  readonly goalId: string;
  readonly milestoneId: string;
  readonly checkinId: string;
}

/**
 * Meta, marco, registro, hábito, área e nota de outro usuário, no padrão de
 * `routines.test.ts`: outro cofre cria os registros e é fechado.
 */
async function foreignGoal(): Promise<ForeignGoal> {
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
  const numeric = other.vault.services.goals.create(ctx, {
    title: 'Meta numérica de outra pessoa',
    kind: 'numeric',
    startValue: 0,
    targetValue: 10,
    unit: 'L',
    startDay: formatDay(Date.now(), TIME_ZONE),
  });
  const withCheckin = other.vault.services.goals.addCheckin(ctx, numeric.id, {
    day: formatDay(Date.now(), TIME_ZONE),
    value: 2,
  });
  const [checkin] = withCheckin.checkins;
  if (checkin === undefined) {
    throw new Error('Esperava um registro de progresso no outro cofre.');
  }
  const byMilestones = other.vault.services.goals.create(ctx, {
    title: 'Meta de marcos de outra pessoa',
    kind: 'milestones',
  });
  const withMilestone = other.vault.services.goals.addMilestone(ctx, byMilestones.id, {
    title: 'Marco de outra pessoa',
  });
  const [milestone] = withMilestone.milestones;
  if (milestone === undefined) {
    throw new Error('Esperava um marco no outro cofre.');
  }
  const [area] = other.vault.services.lifeAreas.list(ctx).items;
  if (area === undefined) {
    throw new Error('Esperava uma área da vida no outro cofre.');
  }
  const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  other.vault.close();
  return {
    lifeAreaId: area.id,
    habitId: habit.id,
    pageId: page.id,
    goalId: numeric.id,
    milestoneId: milestone.id,
    checkinId: checkin.id,
  };
}

describe('metas: CRUD, progresso e revisão', () => {
  it('cria numérica, registra progresso, lê o gráfico, altera e arquiva', async () => {
    const signed = await signedIn();
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const areaId = text(area?.id);
    const created = await createGoal(signed, {
      description: 'Do ritmo de 20 páginas por dia',
      lifeAreaId: areaId,
      startDay: daysFromToday(-10),
    });
    expect(created).toMatchObject({
      title: 'Ler 600 páginas',
      description: 'Do ritmo de 20 páginas por dia',
      lifeAreaId: areaId,
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
      source: 'manual',
      habitId: null,
      habitMetric: null,
      startDay: daysFromToday(-10),
      dueDay: daysFromToday(30),
      completedAt: null,
      archivedAt: null,
      habitRemoved: false,
      revision: 1,
      milestones: [],
      checkins: [],
      progress: { currentValue: 0, percent: 0, status: 'behind' },
    });
    const id = text(created.id);

    const checkin = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: today(), value: 300, note: 'Primeiro terço' },
    });
    expect(checkin.status).toBe(200);
    const withCheckin = await readJson(checkin);
    const checkins = listOf(withCheckin.checkins);
    expect(checkins).toHaveLength(1);
    expect(checkins[0]).toMatchObject({ day: today(), value: 300, note: 'Primeiro terço' });
    expect(withCheckin.progress).toMatchObject({ currentValue: 300, percent: 50 });

    const progress = await call(signed.app, `${API}/goals/${id}/progress`, {
      cookie: signed.cookie,
    });
    expect(progress.status).toBe(200);
    const body = await readJson(progress);
    expect(body).toMatchObject({
      goalId: id,
      currentValue: 300,
      percent: 50,
      status: 'on_track',
      habitRemoved: false,
    });
    expect(listOf(body.real)).toHaveLength(1);
    expect(listOf(body.ideal)).toHaveLength(2);
    // Com velocidade positiva, há data de chegada projetada (2.6).
    expect(record(body.projection ?? {}).day).toBeTypeOf('string');

    // O detalhe traz o registro e o progresso resumido.
    const detail = await readJson(
      await call(signed.app, `${API}/goals/${id}`, { cookie: signed.cookie }),
    );
    expect(detail).toMatchObject({ id, progress: { currentValue: 300, percent: 50 } });
    const detailCheckins = listOf(detail.checkins);
    expect(detailCheckins).toHaveLength(1);
    expect(detailCheckins[0]).toMatchObject({ day: today(), value: 300 });

    expect(
      await readItems(await call(signed.app, `${API}/goals`, { cookie: signed.cookie })),
    ).toHaveLength(1);
    expect(
      await readItems(
        await call(signed.app, `${API}/goals?status=on_track`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(1);
    expect(
      await readItems(
        await call(signed.app, `${API}/goals?status=behind`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(0);

    // Apagar o registro devolve o progresso ao inicial (4.3).
    const withoutCheckin = await readJson(
      await call(signed.app, `${API}/goals/${id}/checkins/${text(detailCheckins[0]?.id)}`, {
        method: 'DELETE',
        cookie: signed.cookie,
      }),
    );
    expect(listOf(withoutCheckin.checkins)).toHaveLength(0);
    expect(withoutCheckin.progress).toMatchObject({ currentValue: 0, percent: 0 });

    const updated = await call(signed.app, `${API}/goals/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Ler 600 páginas até dezembro' },
    });
    expect(await readJson(updated)).toMatchObject({
      title: 'Ler 600 páginas até dezembro',
      revision: 2,
    });
    const stale = await call(signed.app, `${API}/goals/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Outra' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 2 });

    const archived = await call(signed.app, `${API}/goals/${id}/archive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect((await readJson(archived)).archivedAt).toBeTypeOf('number');
    expect(
      await readItems(await call(signed.app, `${API}/goals`, { cookie: signed.cookie })),
    ).toHaveLength(0);
    expect(
      await readItems(
        await call(signed.app, `${API}/goals?archived=true`, { cookie: signed.cookie }),
      ),
    ).toHaveLength(1);
    const unarchived = await call(signed.app, `${API}/goals/${id}/unarchive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect((await readJson(unarchived)).archivedAt).toBeNull();

    const removed = await call(signed.app, `${API}/goals/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(await readJson(removed)).toEqual({ ok: true });
    expect((await call(signed.app, `${API}/goals/${id}`, { cookie: signed.cookie })).status).toBe(
      404,
    );
  });

  it('meta de sim/não conclui e reabre; a numérica só conclui ao atingir', async () => {
    const signed = await signedIn();
    const boolean = await createGoal(signed, {
      title: 'Correr uma maratona',
      kind: 'boolean',
      startValue: null,
      targetValue: null,
      unit: null,
      dueDay: null,
    });
    const booleanId = text(boolean.id);
    expect(boolean.progress).toMatchObject({ percent: 0, status: 'no_due' });

    const completed = await call(signed.app, `${API}/goals/${booleanId}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(completed.status).toBe(200);
    const done = await readJson(completed);
    expect(done.completedAt).toBeTypeOf('number');
    expect(done.progress).toMatchObject({ percent: 100, status: 'completed' });

    const reopened = await call(signed.app, `${API}/goals/${booleanId}/reopen`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect((await readJson(reopened)).completedAt).toBeNull();

    const numeric = await createGoal(signed);
    const numericComplete = await call(signed.app, `${API}/goals/${text(numeric.id)}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(numericComplete.status).toBe(400);
    expect((await readError(numericComplete)).code).toBe('validation_error');
  });

  it('meta por marcos conta os marcos, conclui sozinha e reordena', async () => {
    const signed = await signedIn();
    const created = await createGoal(signed, {
      title: 'Reformar a cozinha',
      kind: 'milestones',
      startValue: null,
      targetValue: null,
      unit: null,
      dueDay: null,
    });
    const id = text(created.id);

    const first = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { title: 'Escolher o piso', dueDay: daysFromToday(7) },
      }),
    );
    const second = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { title: 'Pintar a parede' },
      }),
    );
    const [firstMilestone] = listOf(first.milestones);
    const secondMilestones = listOf(second.milestones);
    expect(secondMilestones).toHaveLength(2);
    const firstId = text(firstMilestone?.id);
    const secondId = text(secondMilestones[1]?.id);

    const halfway = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones/${firstId}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { done: true },
      }),
    );
    expect(halfway.progress).toMatchObject({ percent: 50, status: 'no_due' });

    const allDone = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones/${secondId}`, {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { done: true },
      }),
    );
    expect(allDone.progress).toMatchObject({ percent: 100, status: 'completed' });
    expect(allDone.completedAt).toBeTypeOf('number');

    const reordered = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones/order`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { ids: [secondId, firstId] },
      }),
    );
    expect(listOf(reordered.milestones).map((milestone) => text(milestone.id))).toEqual([
      secondId,
      firstId,
    ]);

    const incomplete = await call(signed.app, `${API}/goals/${id}/milestones/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [firstId] },
    });
    expect(incomplete.status).toBe(400);

    const removed = await readJson(
      await call(signed.app, `${API}/goals/${id}/milestones/${firstId}`, {
        method: 'DELETE',
        cookie: signed.cookie,
      }),
    );
    expect(listOf(removed.milestones)).toHaveLength(1);
  });

  it('meta alimentada por hábito soma as quantidades e recusa check-in manual', async () => {
    const signed = await signedIn();
    const habit = await readJson(
      await call(signed.app, `${API}/habits`, {
        cookie: signed.cookie,
        json: {
          title: 'Ler',
          kind: 'quantity',
          target: 20,
          unit: 'páginas',
          step: 10,
          frequency: 'daily',
        },
      }),
    );
    const habitId = text(habit.id);
    const logged = await call(signed.app, `${API}/habits/${habitId}/logs/${today()}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { value: 204.5 },
    });
    expect(logged.status).toBe(200);

    const created = await createGoal(signed, {
      title: 'Ler 600 páginas no mês',
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      targetValue: 409,
    });
    const id = text(created.id);
    expect(created).toMatchObject({
      source: 'habit',
      habitId,
      habitMetric: 'sum',
      progress: { currentValue: 204.5, percent: 50 },
    });

    const manual = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: today(), value: 500 },
    });
    expect(manual.status).toBe(400);
    expect((await readError(manual)).code).toBe('validation_error');

    const progress = await readJson(
      await call(signed.app, `${API}/goals/${id}/progress`, { cookie: signed.cookie }),
    );
    expect(progress).toMatchObject({ currentValue: 204.5 });
    // A série do hábito tem a linha de partida e o dia com registro (4.1).
    expect(listOf(progress.real).length).toBeGreaterThanOrEqual(1);
  });

  it('reordena pela rota própria, exigindo a lista completa', async () => {
    const signed = await signedIn();
    const first = await createGoal(signed, { title: 'Primeira', dueDay: null });
    const second = await createGoal(signed, { title: 'Segunda', dueDay: null });
    const firstId = text(first.id);
    const secondId = text(second.id);

    const ordered = await call(signed.app, `${API}/goals/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [secondId, firstId] },
    });
    expect(ordered.status).toBe(200);
    expect((await readItems(ordered)).map((goal) => text(goal.id))).toEqual([secondId, firstId]);

    const incomplete = await call(signed.app, `${API}/goals/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [firstId] },
    });
    expect(incomplete.status).toBe(400);
    expect((await readError(incomplete)).code).toBe('validation_error');
  });
});

describe('metas: validação, teto e referência alheia (6.1, 6.3 e 6.6)', () => {
  it('recusa número não finito, dia inválido e futuro, e campo calculado na entrada', async () => {
    const signed = await signedIn();
    const goal = await createGoal(signed, { startDay: daysFromToday(-5) });
    const id = text(goal.id);

    // `1e400` vira `Infinity` no JSON e é recusado antes do serviço (6.1).
    const infinite = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      body: `{"day":"${today()}","value":1e400}`,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(infinite.status).toBe(400);
    expect((await readError(infinite)).code).toBe('validation_error');

    const impossible = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: '2026-02-30', value: 1 },
    });
    expect(impossible.status).toBe(400);
    expect((await readError(impossible)).code).toBe('validation_error');

    const future = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: daysFromToday(1), value: 1 },
    });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('validation_error');

    const beforeStart = await call(signed.app, `${API}/goals/${id}/checkins`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { day: daysFromToday(-6), value: 1 },
    });
    expect(beforeStart.status).toBe(400);

    // `percent`, `status` e os demais cálculos não entram pela porta da frente (5.4).
    for (const extra of [{ percent: 10 }, { status: 'on_track' }, { progress: { percent: 10 } }]) {
      const rejected = await call(signed.app, `${API}/goals`, {
        cookie: signed.cookie,
        json: {
          title: 'Com cálculo',
          kind: 'numeric',
          startValue: 0,
          targetValue: 10,
          ...extra,
        },
      });
      expect(rejected.status).toBe(400);
    }
    const calculatedPatch = await call(signed.app, `${API}/goals/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, habitRemoved: true },
    });
    expect(calculatedPatch.status).toBe(400);

    // Regras cruzadas do contrato: numeral sem alvo, alvo igual ao inicial, unidade fora do
    // tipo e marco em meta que não é de marcos (2.6).
    expect(
      (
        await call(signed.app, `${API}/goals`, {
          cookie: signed.cookie,
          json: { title: 'Sem alvo', kind: 'numeric', startValue: 0 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/goals`, {
          cookie: signed.cookie,
          json: { title: 'Igual', kind: 'numeric', startValue: 5, targetValue: 5 },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/goals`, {
          cookie: signed.cookie,
          json: { title: 'Booleana com unidade', kind: 'boolean', unit: 'kg' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/goals/${id}/milestones`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { title: 'Marco em meta numérica' },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call(signed.app, `${API}/goals?status=talvez`, { cookie: signed.cookie })).status,
    ).toBe(400);

    // Piso do dia de início (SEG-4-01): nem pela rota `0100-01-01` entra, na criação nem na
    // edição, e o serviço repete a mesma mensagem fechada.
    const ancient = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: {
        title: 'Desde 0100',
        kind: 'numeric',
        startValue: 0,
        targetValue: 10,
        startDay: '0100-01-01',
      },
    });
    expect(ancient.status).toBe(400);
    expect((await readError(ancient)).code).toBe('validation_error');
    expect(
      (
        await call(signed.app, `${API}/goals/${id}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { baseRevision: 1, startDay: '1999-12-31' },
        })
      ).status,
    ).toBe(400);
  });

  it('recusa a 201ª meta com 409 e mensagem fechada (6.3 e REV-4-05)', async () => {
    const signed = await signedIn();
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-rota-metas');
    for (let index = 0; index < 200; index += 1) {
      signed.vault.services.goals.create(ctx, {
        title: `Meta ${String(index)}`,
        kind: 'numeric',
        startValue: 0,
        targetValue: 10,
        startDay: today(),
      });
    }
    const extra = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: { title: 'A 201ª', kind: 'boolean' },
    });
    expect(extra.status).toBe(409);
    const error = await readError(extra);
    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Limite de metas atingido.');
  });

  it('recusa o 51º marco com 409 (6.3)', async () => {
    const signed = await signedIn();
    const goal = await createGoal(signed, {
      title: 'Muitos marcos',
      kind: 'milestones',
      startValue: null,
      targetValue: null,
      unit: null,
      dueDay: null,
    });
    const id = text(goal.id);
    for (let index = 0; index < 50; index += 1) {
      const response = await call(signed.app, `${API}/goals/${id}/milestones`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { title: `Marco ${String(index)}` },
      });
      expect(response.status).toBe(200);
    }
    const extra = await call(signed.app, `${API}/goals/${id}/milestones`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { title: 'Marco 51' },
    });
    expect(extra.status).toBe(409);
    const error = await readError(extra);
    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Uma meta vai até 50 marcos.');
  });

  it('referência de outro usuário responde 404 em toda rota de meta (6.2)', async () => {
    const foreign = await foreignGoal();
    const signed = await signedIn();
    const day = today();

    const bodies: readonly Readonly<Record<string, unknown>>[] = [
      {
        title: 'Área alheia',
        kind: 'boolean',
        lifeAreaId: foreign.lifeAreaId,
      },
      {
        title: 'Hábito alheio',
        kind: 'numeric',
        startValue: 0,
        targetValue: 5,
        source: 'habit',
        habitId: foreign.habitId,
        habitMetric: 'sum',
      },
      { title: 'Nota alheia', kind: 'boolean', pageId: foreign.pageId },
    ];
    for (const body of bodies) {
      const response = await call(signed.app, `${API}/goals`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([text(body.title), response.status]).toEqual([text(body.title), 404]);
      expect((await readError(response)).code).toBe('not_found');
    }

    const id = foreign.goalId;
    const requests: readonly (readonly [string, string, unknown?])[] = [
      ['GET', `/goals/${id}`],
      ['PATCH', `/goals/${id}`, { baseRevision: 1, title: 'Nada' }],
      ['DELETE', `/goals/${id}`],
      ['POST', `/goals/${id}/archive`],
      ['POST', `/goals/${id}/unarchive`],
      ['POST', `/goals/${id}/complete`],
      ['POST', `/goals/${id}/reopen`],
      ['GET', `/goals/${id}/progress`],
      ['POST', `/goals/${id}/checkins`, { day, value: 1 }],
      ['DELETE', `/goals/${id}/checkins/${foreign.checkinId}`],
      ['POST', `/goals/${id}/milestones`, { title: 'Marco' }],
      ['PATCH', `/goals/${id}/milestones/${foreign.milestoneId}`, { done: true }],
      ['DELETE', `/goals/${id}/milestones/${foreign.milestoneId}`],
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

    // Marco e registro de outra conta numa meta minha também são 404.
    const mine = await createGoal(signed, {
      title: 'Minha meta de marcos',
      kind: 'milestones',
      startValue: null,
      targetValue: null,
      unit: null,
      dueDay: null,
    });
    const mineId = text(mine.id);
    expect(
      (
        await call(signed.app, `${API}/goals/${mineId}/milestones/${foreign.milestoneId}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { done: true },
        })
      ).status,
    ).toBe(404);
    const numericMine = await createGoal(signed, { title: 'Minha meta numérica' });
    expect(
      (
        await call(
          signed.app,
          `${API}/goals/${text(numericMine.id)}/checkins/${foreign.checkinId}`,
          { method: 'DELETE', cookie: signed.cookie },
        )
      ).status,
    ).toBe(404);

    // Reordenar com id alheio (ou inexistente) responde 404, não 400 (SEG-4-03).
    const order = await call(signed.app, `${API}/goals/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [foreign.goalId] },
    });
    expect(order.status).toBe(404);
    expect((await readError(order)).code).toBe('not_found');

    const milestonesOrder = await call(signed.app, `${API}/goals/${mineId}/milestones/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [foreign.milestoneId] },
    });
    expect(milestonesOrder.status).toBe(404);
    expect((await readError(milestonesOrder)).code).toBe('not_found');

    const foreignMilestonesOrder = await call(
      signed.app,
      `${API}/goals/${foreign.goalId}/milestones/order`,
      {
        method: 'PUT',
        cookie: signed.cookie,
        json: { ids: [foreign.milestoneId] },
      },
    );
    expect(foreignMilestonesOrder.status).toBe(404);
    expect((await readError(foreignMilestonesOrder)).code).toBe('not_found');
  });

  it('sem sessão dá 401 e sem CSRF dá 403, como as outras rotas', async () => {
    const signed = await signedIn();
    expect((await call(signed.app, `${API}/goals`)).status).toBe(401);
    expect((await call(signed.app, `${API}/goals/${MISSING_ID}`)).status).toBe(401);
    const withoutCsrf = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: { title: 'Sem CSRF', kind: 'boolean' },
      headers: { 'X-Cupula-Request': null },
    });
    expect(withoutCsrf.status).toBe(403);
    const withoutOrigin = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: { title: 'Sem origem', kind: 'boolean' },
      headers: { Origin: null },
    });
    expect(withoutOrigin.status).toBe(403);
  });
});
