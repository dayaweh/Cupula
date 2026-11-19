import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  createCupola,
  deleteCupola,
  getCupola,
  isCupolaConflict,
  listCupolaMembers,
  listCupolas,
  removeCupolaMember,
  renameCupola,
  setCupolaMemberRole,
} from './cupolas.ts';
import { isApiError } from './client.ts';

/*
 * Cliente de Cúpulas (contrato da fase 6, seções 5.1 e 5.8).
 *
 * O fake é o servidor: ele cria a cúpula pessoal na primeira leitura, com os seis status
 * padrão, e responde 404 para id inexistente. O que está em teste aqui é o formato de cada
 * chamada, a validação das respostas e o `409` de revisão.
 */

function setup(): FakeApi {
  return new FakeApi().install();
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Cúpulas: consultas', () => {
  it('lista a cúpula pessoal, criada uma vez só, logo no primeiro GET', async () => {
    const api = setup();

    const first = await listCupolas();
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.name).toBe('Pessoal');
    expect(first.items[0]?.isPersonal).toBe(true);
    expect(first.items[0]?.role).toBe('owner');
    expect(first.items[0]?.memberCount).toBe(1);
    expect(first.items[0]?.projectCount).toBe(0);

    const second = await listCupolas();
    expect(second.items).toHaveLength(1);
    expect(api.callsTo('GET', '/cupolas')).toHaveLength(2);
  });

  it('cria, lê e renomeia com baseRevision, traduzindo o 409 em conflito de cúpula', async () => {
    setup();

    const created = await createCupola({ name: 'Casa' });
    expect(created.name).toBe('Casa');
    expect(created.isPersonal).toBe(false);
    expect(created.role).toBe('owner');
    expect(created.revision).toBe(1);

    const detail = await getCupola(created.id);
    expect(detail.name).toBe('Casa');

    const renamed = await renameCupola(created.id, { baseRevision: 1, name: 'Família' });
    expect(renamed.name).toBe('Família');
    expect(renamed.revision).toBe(2);

    const error = await failureOf(renameCupola(created.id, { baseRevision: 1, name: 'Outra aba' }));
    expect(isCupolaConflict(error)).toBe(true);
    if (!isCupolaConflict(error)) throw new Error('Era para ser conflito de cúpula.');
    expect(error.cupolaId).toBe(created.id);
    expect(error.currentRevision).toBe(2);
  });

  it('apaga só cúpula vazia e não pessoal; pessoal e cúpula com projeto recusam', async () => {
    const api = setup();
    const personal = (await listCupolas()).items[0];
    if (personal === undefined) throw new Error('A cúpula pessoal não voltou.');
    const personalError = await failureOf(deleteCupola(personal.id));
    expect(isApiError(personalError) && personalError.status === 409).toBe(true);

    const house = await createCupola({ name: 'Casa' });
    api.addProject('Reforma', { cupolaId: house.id });
    const busyError = await failureOf(deleteCupola(house.id));
    expect(isApiError(busyError) && busyError.status === 409).toBe(true);

    const empty = await createCupola({ name: 'Trabalho' });
    expect(await deleteCupola(empty.id)).toEqual({ ok: true });
    expect((await listCupolas()).items.map((item) => item.name)).not.toContain('Trabalho');
    expect((await listCupolas()).items.map((item) => item.name)).toContain('Casa');
  });

  it('lista membros e recusa remover ou rebaixar o dono da cúpula', async () => {
    const api = setup();
    const cupola = await createCupola({ name: 'Casa' });

    const members = await listCupolaMembers(cupola.id);
    expect(members.items).toHaveLength(1);
    const owner = members.items[0];
    if (owner === undefined) throw new Error('O dono não voltou na lista de membros.');
    expect(owner.role).toBe('owner');

    const demote = await failureOf(
      setCupolaMemberRole(cupola.id, owner.userId, {
        baseRevision: owner.revision,
        role: 'viewer',
      }),
    );
    expect(isApiError(demote) && demote.status === 403).toBe(true);

    const remove = await failureOf(removeCupolaMember(cupola.id, owner.userId));
    expect(isApiError(remove) && remove.status === 403).toBe(true);

    const missing = await failureOf(getCupola('00000000-0000-7000-8000-00000000dead'));
    expect(isApiError(missing) && missing.status === 404).toBe(true);
    expect(api.cupolas).toHaveLength(2);
  });
});
