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
 * Testes HTTP das rotas de rotinas (contrato da fase 2, seções 4.5, 5.4, 6.4 e 9.3 C2).
 *
 * Cobre o que só a rota prova: `/routines/today` (com e sem `date`), a lista curta com passos,
 * `PUT .../steps` na ordem final, a marcação idempotente por passo e dia, o `409` com
 * `details.currentRevision` e os erros específicos — passo de outra rotina e dia fora do
 * intervalo de ±1 ano (4.5).
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';
/** Rotina de todos os dias: aparece em qualquer dia que o teste pedir. */
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

function today(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

function daysFromToday(days: number): string {
  return formatDay(Date.now() + days * 86_400_000, TIME_ZONE);
}

async function createRoutine(
  signed: Signed,
  body: Readonly<Record<string, unknown>> = {},
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/routines`, {
    cookie: signed.cookie,
    json: { title: 'Rotina da manhã', startTime: '07:00', daysOfWeek: EVERY_DAY, ...body },
  });
  expect(response.status).toBe(201);
  return readJson(response);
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

interface ForeignRoutine {
  readonly routineId: string;
  readonly stepId: string;
  readonly pageId: string;
}

/**
 * Rotina de outro usuário (S6), no padrão de `files.test.ts`: outro cofre cria a rotina com
 * um passo e uma nota, e é fechado. Daqui são ids válidos que não existem nesta conta.
 */
async function foreignRoutine(): Promise<ForeignRoutine> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const created = other.vault.services.routines.create(ctx, {
    title: 'Rotina de outra pessoa',
    startTime: '07:00',
    daysOfWeek: EVERY_DAY,
  });
  const withSteps = other.vault.services.routines.replaceSteps(ctx, created.id, {
    baseRevision: created.revision,
    steps: [{ title: 'Passo de outra pessoa' }],
  });
  const [step] = withSteps.steps;
  if (step === undefined) {
    throw new Error('Esperava um passo na rotina do outro cofre.');
  }
  const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  other.vault.close();
  return { routineId: created.id, stepId: step.id, pageId: page.id };
}

describe('rotinas: CRUD, passos e revisão', () => {
  it('cria, lista, substitui os passos e altera com revisão', async () => {
    const signed = await signedIn();
    const created = await createRoutine(signed, {
      icon: '☀️',
      durationMinutes: 45,
      reminderOffsetMinutes: 10,
    });
    expect(created).toMatchObject({
      title: 'Rotina da manhã',
      icon: '☀️',
      startTime: '07:00',
      durationMinutes: 45,
      daysOfWeek: EVERY_DAY,
      reminderOffsetMinutes: 10,
      isActive: true,
      pageId: null,
      position: 0,
      revision: 1,
      steps: [],
    });
    const id = text(created.id);

    const list = await readItems(
      await call(signed.app, `${API}/routines`, { cookie: signed.cookie }),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, steps: [] });

    const withSteps = await call(signed.app, `${API}/routines/${id}/steps`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: {
        baseRevision: 1,
        steps: [{ title: 'Beber água', durationMinutes: 5 }, { title: 'Alongar' }],
      },
    });
    expect(withSteps.status).toBe(200);
    const detail = await readJson(withSteps);
    expect(detail).toMatchObject({ id, revision: 2 });
    expect(listOf(detail.steps).map((step) => [text(step.title), step.position])).toEqual([
      ['Beber água', 0],
      ['Alongar', 1],
    ]);

    // Revisão velha não grava nada (2.8).
    const stale = await call(signed.app, `${API}/routines/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Outra rotina' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 2 });

    const updated = await call(signed.app, `${API}/routines/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, title: 'Rotina da manhã e do café' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      title: 'Rotina da manhã e do café',
      revision: 3,
    });

    const removed = await call(signed.app, `${API}/routines/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect(
      (await call(signed.app, `${API}/routines/${id}`, { cookie: signed.cookie })).status,
    ).toBe(404);
  });

  it('erros específicos: 404, dias vazios, passo repetido e revisão ausente', async () => {
    const signed = await signedIn();
    expect(
      (await call(signed.app, `${API}/routines/${MISSING_ID}`, { cookie: signed.cookie })).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/routines`, {
          cookie: signed.cookie,
          json: { title: 'Sem dias', startTime: '07:00', daysOfWeek: [] },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/routines`, {
          cookie: signed.cookie,
          json: { title: 'Dia repetido', startTime: '07:00', daysOfWeek: [1, 1] },
        })
      ).status,
    ).toBe(400);

    const routine = await createRoutine(signed);
    const id = text(routine.id);
    // Lista de passos com id repetido é recusada pelo contrato.
    expect(
      (
        await call(signed.app, `${API}/routines/${id}/steps`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: {
            baseRevision: 1,
            steps: [
              { id: MISSING_ID, title: 'Um' },
              { id: MISSING_ID, title: 'Dois' },
            ],
          },
        })
      ).status,
    ).toBe(400);
    // Revisão é obrigatória em toda escrita (2.8).
    expect(
      (
        await call(signed.app, `${API}/routines/${id}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { title: 'Sem revisão' },
        })
      ).status,
    ).toBe(400);
  });
});

describe('rotinas: o dia e as marcações', () => {
  async function routineWithSteps(signed: Signed): Promise<{ id: string; stepIds: string[] }> {
    const routine = await createRoutine(signed, { title: 'Começar o dia' });
    const id = text(routine.id);
    const response = await call(signed.app, `${API}/routines/${id}/steps`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: {
        baseRevision: 1,
        steps: [{ title: 'Beber água' }, { title: 'Alongar' }],
      },
    });
    const steps = listOf((await readJson(response)).steps);
    return { id, stepIds: steps.map((step) => text(step.id)) };
  }

  it('GET /routines/today devolve o estado do dia e a marcação é idempotente', async () => {
    const signed = await signedIn();
    const { id, stepIds } = await routineWithSteps(signed);
    const [water, stretch] = stepIds.map(text);
    if (water === undefined || stretch === undefined) {
      throw new Error('Esperava dois passos.');
    }

    const day = today();
    const listed = await readJson(
      await call(signed.app, `${API}/routines/today?date=${day}`, { cookie: signed.cookie }),
    );
    const items = listOf(listed.items);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      routineId: id,
      day,
      total: 2,
      checked: 0,
      done: false,
    });
    expect(listOf(items[0]?.steps).map((step) => step.checked)).toEqual([false, false]);

    // Sem `date`, a rota usa hoje no fuso do usuário e encontra a mesma rotina.
    const implicit = await readJson(
      await call(signed.app, `${API}/routines/today`, { cookie: signed.cookie }),
    );
    expect(listOf(implicit.items).map((item) => text(item.routineId))).toContain(id);

    const check = await call(signed.app, `${API}/routines/${id}/check`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { stepId: water, day, checked: true },
    });
    expect(check.status).toBe(200);
    const status = await readJson(check);
    expect(status).toMatchObject({ routineId: id, day, total: 2, checked: 1, done: false });
    expect(listOf(status.steps)[0]?.checkedAt).toBeTypeOf('number');

    // Marcar de novo o mesmo passo no mesmo dia não cria outra marcação.
    const again = await readJson(
      await call(signed.app, `${API}/routines/${id}/check`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { stepId: water, day, checked: true },
      }),
    );
    expect(again).toMatchObject({ checked: 1 });

    const complete = await readJson(
      await call(signed.app, `${API}/routines/${id}/check`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { stepId: stretch, day, checked: true },
      }),
    );
    expect(complete).toMatchObject({ checked: 2, done: true });

    const unchecked = await readJson(
      await call(signed.app, `${API}/routines/${id}/check`, {
        method: 'POST',
        cookie: signed.cookie,
        json: { stepId: water, day, checked: false },
      }),
    );
    expect(unchecked).toMatchObject({ checked: 1, done: false });
  });

  it('erros: dia fora de ±1 ano, dia malformado e passo de outra rotina', async () => {
    const signed = await signedIn();
    const { id, stepIds } = await routineWithSteps(signed);
    const [water] = stepIds.map(text);
    if (water === undefined) {
      throw new Error('Esperava um passo.');
    }

    const tooFar = await call(signed.app, `${API}/routines/${id}/check`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { stepId: water, day: daysFromToday(400), checked: true },
    });
    expect(tooFar.status).toBe(400);
    expect((await readError(tooFar)).message).toBe(
      'Só dá para marcar passos de até um ano atrás ou à frente.',
    );

    expect(
      (
        await call(signed.app, `${API}/routines/${id}/check`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { stepId: water, day: '2026-02-30', checked: true },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call(signed.app, `${API}/routines/today?date=2026-02-30`, { cookie: signed.cookie }))
        .status,
    ).toBe(400);

    // Passo de outra rotina do mesmo usuário é 404 (6.6).
    const other = await routineWithSteps(signed);
    const [foreign] = other.stepIds.map(text);
    if (foreign === undefined) {
      throw new Error('Esperava um passo da outra rotina.');
    }
    expect(
      (
        await call(signed.app, `${API}/routines/${id}/check`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { stepId: foreign, day: today(), checked: true },
        })
      ).status,
    ).toBe(404);
  });
});

describe('S6: rotina e nota de outro usuário dão 404', () => {
  it('GET, PATCH, DELETE, passos e marcação não enxergam a rotina alheia', async () => {
    const signed = await signedIn();
    const foreign = await foreignRoutine();

    const read = await call(signed.app, `${API}/routines/${foreign.routineId}`, {
      cookie: signed.cookie,
    });
    expect(read.status).toBe(404);
    expect((await readError(read)).code).toBe('not_found');

    expect(
      (
        await call(signed.app, `${API}/routines/${foreign.routineId}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { baseRevision: 1, title: 'Invadida' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/routines/${foreign.routineId}/steps`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { baseRevision: 1, steps: [{ title: 'Passo novo' }] },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/routines/${foreign.routineId}/check`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { stepId: foreign.stepId, day: today(), checked: true },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/routines/${foreign.routineId}`, {
          method: 'DELETE',
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(404);

    // A lista é do usuário da sessão: a rotina alheia não aparece.
    expect(
      (await readItems(await call(signed.app, `${API}/routines`, { cookie: signed.cookie })))
        .length,
    ).toBe(0);

    // Passo alheio numa rotina própria também é 404 (6.6).
    const created = await createRoutine(signed, { title: 'Minha rotina' });
    const ownId = text(created.id);
    const steps = await call(signed.app, `${API}/routines/${ownId}/steps`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { baseRevision: 1, steps: [{ title: 'Meu passo' }] },
    });
    expect(steps.status).toBe(200);
    expect(
      (
        await call(signed.app, `${API}/routines/${ownId}/check`, {
          method: 'POST',
          cookie: signed.cookie,
          json: { stepId: foreign.stepId, day: today(), checked: true },
        })
      ).status,
    ).toBe(404);

    // `pageId` alheio é conferido como "do usuário e vivo" na criação e na alteração.
    expect(
      (
        await call(signed.app, `${API}/routines`, {
          cookie: signed.cookie,
          json: {
            title: 'Com nota alheia',
            startTime: '08:00',
            daysOfWeek: EVERY_DAY,
            pageId: foreign.pageId,
          },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(signed.app, `${API}/routines/${ownId}`, {
          method: 'PATCH',
          cookie: signed.cookie,
          json: { baseRevision: 2, pageId: foreign.pageId },
        })
      ).status,
    ).toBe(404);
  });
});
