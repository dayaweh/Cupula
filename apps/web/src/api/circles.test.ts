import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  createCircle,
  deleteCircle,
  isCircleConflict,
  listCircles,
  reorderCircles,
  updateCircle,
} from './circles.ts';
import { listPeople } from './people.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Círculos', () => {
  it('lista a semente na ordem com a contagem de pessoas', async () => {
    const api = setup();
    const familia = api.circles.find((circle) => circle.name === 'Família');
    if (familia === undefined) throw new Error('Semente ausente no fake.');
    api.addPerson('Helena Prado', { circleIds: [familia.id] });

    const list = await listCircles();
    expect(list.items.map((circle) => [circle.name, circle.palette, circle.position])).toEqual([
      ['Família', 'magenta', 0],
      ['Amigos', 'teal', 1],
      ['Trabalho', 'blue', 2],
      ['Conhecidos', 'amber', 3],
    ]);
    expect(list.items[0]?.personCount).toBe(1);
    expect(list.items[1]?.personCount).toBe(0);
  });

  it('cria, renomeia e recolore com revisão, recusando nome repetido', async () => {
    setup();
    const created = await createCircle({ name: 'Vizinhança', palette: 'violet' });
    expect(created).toMatchObject({ name: 'Vizinhança', palette: 'violet', position: 4 });

    const updated = await updateCircle(created.id, {
      baseRevision: 1,
      name: 'Vizinhos',
      palette: 'orange',
    });
    expect(updated).toMatchObject({ name: 'Vizinhos', palette: 'orange', revision: 2 });

    const duplicate = await failureOf(createCircle({ name: 'vizinhos', palette: 'red' }));
    expect(duplicate).not.toBeNull();

    const stale = await failureOf(updateCircle(created.id, { baseRevision: 1, name: 'Outra aba' }));
    expect(isCircleConflict(stale)).toBe(true);
    if (!isCircleConflict(stale)) throw new Error('Era conflito de círculo.');
    expect(stale.currentRevision).toBe(2);
  });

  it('apaga o círculo sem apagar ninguém e devolve quantas pessoas saíram', async () => {
    const api = setup();
    const familia = api.circles.find((circle) => circle.name === 'Família');
    const amigos = api.circles.find((circle) => circle.name === 'Amigos');
    if (familia === undefined || amigos === undefined) throw new Error('Semente ausente.');
    const helena = api.addPerson('Helena Prado', { circleIds: [familia.id, amigos.id] });
    expect(helena.name).toBe('Helena Prado');

    const deleted = await deleteCircle(familia.id);
    expect(deleted).toEqual({ ok: true, personCount: 1 });

    const people = await listPeople();
    expect(people.items[0]?.circles.map((circle) => circle.name)).toEqual(['Amigos']);
    expect((await listCircles()).items.map((circle) => circle.name)).not.toContain('Família');
    const missing = await failureOf(deleteCircle(familia.id));
    expect(missing).not.toBeNull();
  });

  it('reordena numa escrita só', async () => {
    setup();
    const before = await listCircles();
    const ids = before.items.map((circle) => circle.id).reverse();

    const ordered = await reorderCircles(ids);
    expect(ordered.items.map((circle) => circle.id)).toEqual(ids);
    expect(ordered.items.map((circle) => circle.position)).toEqual([0, 1, 2, 3]);
    expect((await listCircles()).items.map((circle) => circle.name)).toEqual([
      'Conhecidos',
      'Trabalho',
      'Amigos',
      'Família',
    ]);

    const invalid = await failureOf(reorderCircles(ids.slice(1)));
    expect(invalid).not.toBeNull();
  });
});
