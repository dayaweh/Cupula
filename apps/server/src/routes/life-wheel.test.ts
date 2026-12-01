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
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const TIME_ZONE = 'America/Sao_Paulo';

function today(): string {
  return formatDay(FIXED_NOW, TIME_ZONE);
}

function monthFromToday(offset: number): string {
  const current = today();
  const index = Number(current.slice(0, 4)) * 12 + Number(current.slice(5, 7)) - 1 + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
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

async function foreignArea(): Promise<string> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const [area] = other.vault.services.lifeAreas.list(ctx).items;
  if (area === undefined) {
    throw new Error('Esperava uma área da vida no outro cofre.');
  }
  other.vault.close();
  return area.id;
}

describe('roda da vida: leitura e escrita do mês', () => {
  it('lê os meses sem avaliação, grava, substitui o mês inteiro e apaga', async () => {
    const signed = await signedIn();
    const areas = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const [firstArea, secondArea] = areas;
    const firstId = text(firstArea?.id);
    const secondId = text(secondArea?.id);
    const current = monthFromToday(0);

    const empty = await call(
      signed.app,
      `${API}/life-wheel?from=${monthFromToday(-2)}&to=${current}`,
      { cookie: signed.cookie },
    );
    expect(empty.status).toBe(200);
    const months = listOf((await readJson(empty)).items);
    expect(months.map((month) => text(month.month))).toEqual([
      monthFromToday(-2),
      monthFromToday(-1),
      current,
    ]);
    expect(months.map((month) => listOf(month.scores).length)).toEqual([0, 0, 0]);

    const saved = await call(signed.app, `${API}/life-wheel/${current}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: {
        scores: [
          { lifeAreaId: firstId, score: 8, note: 'Semana tranquila' },
          { lifeAreaId: secondId, score: 6 },
        ],
      },
    });
    expect(saved.status).toBe(200);
    const month = await readJson(saved);
    expect(month.month).toBe(current);
    const scores = listOf(month.scores);
    expect(scores).toHaveLength(2);
    expect(scores[0]).toMatchObject({
      lifeAreaId: firstId,
      score: 8,
      note: 'Semana tranquila',
    });
    expect(scores[0]?.lifeAreaName).toBeTypeOf('string');
    expect(scores[1]).toMatchObject({ lifeAreaId: secondId, score: 6, note: null });

    const readBack = listOf(
      (
        await readJson(
          await call(signed.app, `${API}/life-wheel?from=${current}&to=${current}`, {
            cookie: signed.cookie,
          }),
        )
      ).items,
    );
    expect(readBack).toHaveLength(1);
    expect(listOf(readBack[0]?.scores)).toHaveLength(2);

    const replaced = await readJson(
      await call(signed.app, `${API}/life-wheel/${current}`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { scores: [{ lifeAreaId: secondId, score: 9 }] },
      }),
    );
    expect(listOf(replaced.scores).map((score) => text(score.lifeAreaId))).toEqual([secondId]);

    const cleared = await readJson(
      await call(signed.app, `${API}/life-wheel/${current}`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { scores: [] },
      }),
    );
    expect(listOf(cleared.scores)).toHaveLength(0);
  });

  it('guarda a nota de texto literalmente, sem interpretar marcação (6.6)', async () => {
    const signed = await signedIn();
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const note = '<b>oi</b> <script>alert(1)</script>';
    const saved = await readJson(
      await call(signed.app, `${API}/life-wheel/${monthFromToday(0)}`, {
        method: 'PUT',
        cookie: signed.cookie,
        json: { scores: [{ lifeAreaId: text(area?.id), score: 7, note }] },
      }),
    );
    const [score] = listOf(saved.scores);
    expect(score?.note).toBe(note);
  });
});

describe('roda da vida: validação e referência alheia (6.1, 6.3 e 6.6)', () => {
  it('recusa mês inválido, mês futuro, intervalo acima de 24 meses e nota fora da escala', async () => {
    const signed = await signedIn();
    const [area] = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const areaId = text(area?.id);

    const future = await call(signed.app, `${API}/life-wheel/${monthFromToday(1)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { scores: [{ lifeAreaId: areaId, score: 5 }] },
    });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('validation_error');

    const impossible = await call(signed.app, `${API}/life-wheel/2026-13`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { scores: [] },
    });
    expect(impossible.status).toBe(400);

    expect(
      (
        await call(signed.app, `${API}/life-wheel?from=2026-13&to=2026-12`, {
          cookie: signed.cookie,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          signed.app,
          `${API}/life-wheel?from=${monthFromToday(0)}&to=${monthFromToday(-1)}`,
          {
            cookie: signed.cookie,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          signed.app,
          `${API}/life-wheel?from=${monthFromToday(-24)}&to=${monthFromToday(0)}`,
          {
            cookie: signed.cookie,
          },
        )
      ).status,
    ).toBe(400);

    const current = monthFromToday(0);
    for (const score of [11, -1, 4.5]) {
      expect(
        (
          await call(signed.app, `${API}/life-wheel/${current}`, {
            method: 'PUT',
            cookie: signed.cookie,
            json: { scores: [{ lifeAreaId: areaId, score }] },
          })
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await call(signed.app, `${API}/life-wheel/${current}`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: {
            scores: [
              { lifeAreaId: areaId, score: 5 },
              { lifeAreaId: areaId, score: 6 },
            ],
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/life-wheel/${current}`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { scores: [{ lifeAreaId: areaId, score: 5, note: 'x'.repeat(501) }] },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(signed.app, `${API}/life-wheel/${current}`, {
          method: 'PUT',
          cookie: signed.cookie,
          json: { scores: [{ lifeAreaId: areaId, score: 5 }], month: current },
        })
      ).status,
    ).toBe(400);
  });

  it('área da vida de outro usuário responde 404 (6.2)', async () => {
    const signed = await signedIn();
    const foreignAreaId = await foreignArea();
    const response = await call(signed.app, `${API}/life-wheel/${monthFromToday(0)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { scores: [{ lifeAreaId: foreignAreaId, score: 5 }] },
    });
    expect(response.status).toBe(404);
    expect((await readError(response)).code).toBe('not_found');
  });

  it('sem sessão dá 401 e sem CSRF dá 403, como as outras rotas', async () => {
    const signed = await signedIn();
    expect(
      (
        await call(
          signed.app,
          `${API}/life-wheel?from=${monthFromToday(0)}&to=${monthFromToday(0)}`,
        )
      ).status,
    ).toBe(401);
    const withoutCsrf = await call(signed.app, `${API}/life-wheel/${monthFromToday(0)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { scores: [] },
      headers: { 'X-Cupula-Request': null },
    });
    expect(withoutCsrf.status).toBe(403);
    const withoutOrigin = await call(signed.app, `${API}/life-wheel/${monthFromToday(0)}`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { scores: [] },
      headers: { Origin: null },
    });
    expect(withoutOrigin.status).toBe(403);
  });

  it('a leitura da Roda ganha a contagem de sonhos ativos e realizados por área', async () => {
    const signed = await signedIn();
    const areas = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const areaId = text(areas[0]?.id);
    const active = await call(signed.app, `${API}/dreams`, {
      cookie: signed.cookie,
      json: { title: 'Casa de pedra', lifeAreaId: areaId },
    });
    expect(active.status).toBe(201);
    const realizedDream = await call(signed.app, `${API}/dreams`, {
      cookie: signed.cookie,
      json: { title: 'Farol', lifeAreaId: areaId },
    });
    expect(realizedDream.status).toBe(201);
    const realizedId = text((await readJson(realizedDream)).id);
    const realized = await call(signed.app, `${API}/dreams/${realizedId}/realize`, {
      cookie: signed.cookie,
      json: { day: today() },
    });
    expect(realized.status).toBe(200);

    const response = await call(
      signed.app,
      `${API}/life-wheel?from=${monthFromToday(0)}&to=${monthFromToday(0)}`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(200);
    expect((await readJson(response)).dreamCounts).toEqual([
      { lifeAreaId: areaId, active: 1, realized: 1 },
    ]);
  });
});
