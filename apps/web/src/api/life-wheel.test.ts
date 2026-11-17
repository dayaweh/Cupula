import type { LifeArea } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import { listLifeWheel, saveLifeWheelMonth } from './life-wheel.ts';

/*
 * Cliente da Roda da Vida (contrato da fase 4, seções 5.3 e 5.5).
 *
 * Uma avaliação por mês (`AAAA-MM`), com as áreas da vida do usuário na ordem delas; o `PUT`
 * substitui o mês inteiro. O fake valida as mesmas regras de forma e de mês futuro.
 */

const MONTH = '2026-11';

function area(api: FakeApi, name: string, position: number): LifeArea {
  const created: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(created);
  return created;
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente da Roda da Vida', () => {
  it('grava o mês inteiro e lê o intervalo na ordem das áreas', async () => {
    const api = new FakeApi().install();
    const saude = area(api, 'Saúde', 0);
    const carreira = area(api, 'Carreira', 1);

    const saved = await saveLifeWheelMonth(MONTH, {
      scores: [
        { lifeAreaId: carreira.id, score: 6 },
        { lifeAreaId: saude.id, score: 9, note: 'Dormindo bem' },
      ],
    });
    expect(saved.month).toBe(MONTH);
    expect(saved.scores.map((score) => score.lifeAreaName)).toEqual(['Saúde', 'Carreira']);
    expect(saved.scores[0]?.score).toBe(9);
    expect(saved.scores[0]?.note).toBe('Dormindo bem');

    const call = api.callsTo('PUT', `/life-wheel/${MONTH}`)[0];
    expect(call?.body).toEqual({
      scores: [
        { lifeAreaId: carreira.id, score: 6 },
        { lifeAreaId: saude.id, score: 9, note: 'Dormindo bem' },
      ],
    });

    const listed = await listLifeWheel(MONTH, MONTH);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.month).toBe(MONTH);
    expect(api.callsTo('GET', '/life-wheel')[0]?.query.get('from')).toBe(MONTH);
    expect(api.callsTo('GET', '/life-wheel')[0]?.query.get('to')).toBe(MONTH);
  });

  it('substitui o mês: a segunda gravação apaga a primeira', async () => {
    const api = new FakeApi().install();
    const saude = area(api, 'Saúde', 0);
    await saveLifeWheelMonth(MONTH, { scores: [{ lifeAreaId: saude.id, score: 8 }] });

    const replaced = await saveLifeWheelMonth(MONTH, {
      scores: [{ lifeAreaId: saude.id, score: 4 }],
    });
    expect(replaced.scores).toHaveLength(1);
    expect(replaced.scores[0]?.score).toBe(4);
    expect(api.lifeWheelScores).toHaveLength(1);

    // Lista vazia apaga a avaliação do mês (4.4). O mês continua no intervalo, sem nota.
    await saveLifeWheelMonth(MONTH, { scores: [] });
    expect((await listLifeWheel(MONTH, MONTH)).items).toEqual([{ month: MONTH, scores: [] }]);
  });

  it('recusa mês futuro, mês malformado e área desconhecida', async () => {
    const api = new FakeApi().install();
    const saude = area(api, 'Saúde', 0);

    const future = await failureOf(
      saveLifeWheelMonth('2026-12', { scores: [{ lifeAreaId: saude.id, score: 5 }] }),
    );
    expect(isApiError(future) && future.status === 400).toBe(true);

    const malformed = await failureOf(saveLifeWheelMonth('2026-13', { scores: [] }));
    expect(isApiError(malformed) && malformed.status === 400).toBe(true);

    const unknown = await failureOf(
      saveLifeWheelMonth(MONTH, { scores: [{ lifeAreaId: api.id(), score: 5 }] }),
    );
    expect(isApiError(unknown) && unknown.status === 404).toBe(true);
  });

  it('recusa intervalo invertido e intervalo acima de 24 meses', async () => {
    new FakeApi().install();

    const inverted = await failureOf(listLifeWheel('2026-11', '2026-10'));
    expect(isApiError(inverted) && inverted.status === 400).toBe(true);

    const tooLong = await failureOf(listLifeWheel('2024-01', '2026-12'));
    expect(isApiError(tooLong) && tooLong.status === 400).toBe(true);
  });
});
