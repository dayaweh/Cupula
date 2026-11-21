import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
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

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

async function listCircles(signed: Signed): Promise<Record<string, unknown>[]> {
  return readItems(await call(signed.app, `${API}/circles`, { cookie: signed.cookie }));
}

async function createCircle(
  signed: Signed,
  name: string,
  palette = 'violet',
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/circles`, {
    cookie: signed.cookie,
    json: { name, palette },
  });
  expect(response.status).toBe(201);
  return record(await readJson(response));
}

describe('círculos', () => {
  it('nascem os quatro da semente e o setup não duplica', async () => {
    const signed = await signedIn();
    const circles = await listCircles(signed);
    expect(circles.map((circle) => circle.name)).toEqual([
      'Família',
      'Amigos',
      'Trabalho',
      'Conhecidos',
    ]);
    expect(circles.map((circle) => circle.palette)).toEqual(['magenta', 'teal', 'blue', 'amber']);
    expect(circles.every((circle) => circle.personCount === 0 && circle.revision === 1)).toBe(true);
  });

  it('cria, renomeia, recolore e recusa nome repetido e paleta fora da lista', async () => {
    const signed = await signedIn();
    const created = await createCircle(signed, 'Vizinhança');
    const id = text(created.id);
    expect(created).toMatchObject({
      name: 'Vizinhança',
      palette: 'violet',
      position: 4,
      personCount: 0,
      revision: 1,
    });

    const renamed = await call(signed.app, `${API}/circles/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Bairro', palette: 'red' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({
      id,
      name: 'Bairro',
      palette: 'red',
      revision: 2,
    });

    const duplicate = await call(signed.app, `${API}/circles`, {
      cookie: signed.cookie,
      json: { name: 'bairro', palette: 'teal' },
    });
    expect(duplicate.status).toBe(409);
    expect((await readError(duplicate)).code).toBe('conflict');

    for (const json of [
      { name: '   ', palette: 'teal' },
      { name: 'X', palette: 'rosa' },
    ]) {
      const invalid = await call(signed.app, `${API}/circles`, { cookie: signed.cookie, json });
      expect(invalid.status).toBe(400);
    }

    const stale = await call(signed.app, `${API}/circles/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Outro' },
    });
    expect(stale.status).toBe(409);
    expect(
      (await call(signed.app, `${API}/circles/${MISSING_ID}`, { cookie: signed.cookie })).status,
    ).toBe(404);
  });

  it('reordena numa escrita só e o desfazer devolve a ordem inteira', async () => {
    const signed = await signedIn();
    const before = (await listCircles(signed)).map((circle) => text(circle.id));
    const reversed = [...before].reverse();

    const ordered = await call(signed.app, `${API}/circles/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: reversed },
    });
    expect(ordered.status).toBe(200);
    expect((await readItems(ordered)).map((circle) => text(circle.id))).toEqual(reversed);

    const partial = await call(signed.app, `${API}/circles/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: reversed.slice(1) },
    });
    expect(partial.status).toBe(200);
    expect((await readItems(partial)).map((circle) => text(circle.id))).toEqual([
      ...reversed.slice(1),
      reversed[0],
    ]);
    const unknown = await call(signed.app, `${API}/circles/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { ids: [MISSING_ID] },
    });
    expect(unknown.status).toBe(404);

    const [entry] = await readItems(
      await call(signed.app, `${API}/activity?entityType=circle_order&limit=2`, {
        cookie: signed.cookie,
      }),
    );
    expect(entry).toMatchObject({ undoable: true });
    const undo = await call(signed.app, `${API}/activity/${text(entry?.id)}/undo`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(undo.status).toBe(200);
    expect((await listCircles(signed)).map((circle) => text(circle.id))).toEqual(reversed);
  });

  it('apagar tira as pessoas do círculo sem apagar ninguém e o desfazer religa', async () => {
    const signed = await signedIn();
    const created = await createCircle(signed, 'Vizinhança');
    const circleId = text(created.id);

    const helena = await readJson(
      await call(signed.app, `${API}/people`, {
        cookie: signed.cookie,
        json: { name: 'Helena Prado', circleIds: [circleId] },
      }),
    );
    const personId = text(helena.id);

    const counted = (await listCircles(signed)).find((circle) => circle.id === circleId);
    expect(counted?.personCount).toBe(1);

    const removed = await call(signed.app, `${API}/circles/${circleId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true, personCount: 1 });

    expect((await listCircles(signed)).map((circle) => circle.id)).not.toContain(circleId);
    const afterDelete = await readJson(
      await call(signed.app, `${API}/people/${personId}`, { cookie: signed.cookie }),
    );
    expect(afterDelete).toMatchObject({ id: personId, name: 'Helena Prado', circles: [] });

    const [entry] = await readItems(
      await call(signed.app, `${API}/activity?entityType=circle_delete&limit=1`, {
        cookie: signed.cookie,
      }),
    );
    const undo = await call(signed.app, `${API}/activity/${text(entry?.id)}/undo`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(undo.status).toBe(200);
    const restored = await readJson(
      await call(signed.app, `${API}/people/${personId}`, { cookie: signed.cookie }),
    );
    expect(restored.circles).toMatchObject([{ id: circleId, name: 'Vizinhança' }]);
  });

  it('recusa o 31º círculo com 409', async () => {
    const signed = await signedIn();
    for (let index = 0; index < LIMITS.circles * 2; index += 1) {
      const response = await call(signed.app, `${API}/circles`, {
        cookie: signed.cookie,
        json: { name: `Círculo ${String(index)}`, palette: 'teal' },
      });
      expect([200, 201, 409]).toContain(response.status);
      if (response.status === 409) {
        expect((await readError(response)).code).toBe('conflict');
        break;
      }
    }
    expect((await listCircles(signed)).length).toBe(LIMITS.circles);
  });
});
