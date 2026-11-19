import { afterEach, describe, expect, it } from 'vitest';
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

/**
 * Testes HTTP das cúpulas (contrato da fase 6, seções 2.1, 5.1 e 6.7).
 *
 * Cobre o que só a rota prova: a lista com a pessoal semeada na abertura do cofre, criar,
 * ler, renomear com revisão, apagar (recusando a pessoal e a cúpula com projeto) e a
 * leitura de membros com o dono. A matriz de papéis com usuário sintético é provada nos
 * serviços (B2); aqui a sessão do cofre é de um usuário só e as rotas de papel existem para
 * a importação/teste e para a fase de multiusuário (5.1).
 */

afterEach(cleanup);

async function createCupola(signed: Signed, name = 'Casa'): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/cupolas`, {
    cookie: signed.cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('cúpulas: lista, criação, leitura, renome e exclusão (5.1)', () => {
  it('a pessoal nasce sozinha, cria a "Casa" e renomeia com revisão', async () => {
    const signed = await signedIn();
    const seeded = await readItems(
      await call(signed.app, `${API}/cupolas`, { cookie: signed.cookie }),
    );
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatchObject({
      name: 'Pessoal',
      isPersonal: true,
      role: 'owner',
      memberCount: 1,
      projectCount: 0,
      revision: 1,
    });
    const personalId = text(seeded[0]?.id);

    const created = await createCupola(signed);
    const id = text(created.id);
    expect(created).toMatchObject({
      name: 'Casa',
      isPersonal: false,
      role: 'owner',
      memberCount: 1,
      projectCount: 0,
      revision: 1,
    });

    const list = await readItems(
      await call(signed.app, `${API}/cupolas`, { cookie: signed.cookie }),
    );
    expect(list.map((item) => text(item.name))).toEqual(['Pessoal', 'Casa']);

    const detail = await call(signed.app, `${API}/cupolas/${id}`, { cookie: signed.cookie });
    expect(await readJson(detail)).toMatchObject({ id, name: 'Casa', role: 'owner' });

    const renamed = await call(signed.app, `${API}/cupolas/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Casa da praia' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({ name: 'Casa da praia', revision: 2 });

    // A cúpula pessoal não é renomeada? Ela pode ser renomeada pelo dono; o que não pode é
    // ser apagada (2.1). A recusa de exclusão vem no próximo teste.
    const deleted = await call(signed.app, `${API}/cupolas/${id}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(await readJson(deleted)).toEqual({ ok: true });
    const remaining = await readItems(
      await call(signed.app, `${API}/cupolas`, { cookie: signed.cookie }),
    );
    expect(remaining.map((item) => text(item.id))).toEqual([personalId]);
  });

  it('recusa apagar a cúpula pessoal e a cúpula com projeto vivo (409)', async () => {
    const signed = await signedIn();
    const personal = await readItems(
      await call(signed.app, `${API}/cupolas`, { cookie: signed.cookie }),
    );
    const personalId = text(personal[0]?.id);
    const blocked = await call(signed.app, `${API}/cupolas/${personalId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(blocked.status).toBe(409);

    const space = await createCupola(signed);
    const project = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: { cupolaId: text(space.id), name: 'Reforma' },
    });
    expect(project.status).toBe(201);

    const withProject = await call(signed.app, `${API}/cupolas/${text(space.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(withProject.status).toBe(409);
  });

  it('lista os membros com o dono e recusa mexer no dono (409)', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const id = text(space.id);
    const members = await readItems(
      await call(signed.app, `${API}/cupolas/${id}/members`, { cookie: signed.cookie }),
    );
    expect(members).toHaveLength(1);
    const owner = members[0];
    expect(owner).toMatchObject({ displayName: 'Você', role: 'owner', revision: 1 });
    const ownerId = text(owner?.userId);

    const demote = await call(signed.app, `${API}/cupolas/${id}/members/${ownerId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, role: 'editor' },
    });
    expect(demote.status).toBe(409);

    const remove = await call(signed.app, `${API}/cupolas/${id}/members/${ownerId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(remove.status).toBe(409);
  });

  it('renomeia com revisão otimista e valida o nome com 400', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const id = text(space.id);

    const renamed = await call(signed.app, `${API}/cupolas/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Casa da praia' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({ name: 'Casa da praia', revision: 2 });

    const stale = await call(signed.app, `${API}/cupolas/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Outra' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).details).toMatchObject({ currentRevision: 2 });

    for (const body of [
      { name: '' },
      { name: 'x'.repeat(81) },
      { name: 'Casa', isPersonal: true },
    ]) {
      const response = await call(signed.app, `${API}/cupolas`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    const blank = await call(signed.app, `${API}/cupolas/${id}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, name: '   ' },
    });
    expect(blank.status).toBe(400);
  });
});
